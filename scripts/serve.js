// Minimal static server for dist/ (no runtime dependencies). Used by `npm run dev` and the browser test.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, join, extname, sep } from 'node:path';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

function notFound(response) {
  response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Not found');
}

export async function createStaticServer({ root = resolve(import.meta.dirname, '..', 'dist'), port = 0, host = '127.0.0.1' } = {}) {
  const base = resolve(root);
  const server = createServer(async (request, response) => {
    try {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        response.writeHead(405, { allow: 'GET, HEAD' }).end('Method not allowed');
        return;
      }
      const url = new URL(request.url ?? '/', 'http://127.0.0.1');
      let pathname;
      try {
        pathname = decodeURIComponent(url.pathname);
      } catch {
        response.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' }).end('Bad request');
        return;
      }
      if (pathname.includes('\0')) {
        response.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' }).end('Bad request');
        return;
      }
      if (pathname.endsWith('/')) pathname += 'index.html';
      const candidate = resolve(join(base, pathname));
      if (candidate !== base && !candidate.startsWith(base + sep)) {
        response.writeHead(403).end('Forbidden');
        return;
      }
      let filePath = candidate;
      try {
        if ((await stat(filePath)).isDirectory()) filePath = join(filePath, 'index.html');
      } catch (error) {
        if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') {
          notFound(response);
          return;
        }
        throw error;
      }
      let body;
      try {
        body = await readFile(filePath);
      } catch (error) {
        if (error?.code === 'ENOENT' || error?.code === 'EISDIR') {
          notFound(response);
          return;
        }
        throw error;
      }
      response.writeHead(200, {
        'content-type': MIME[extname(filePath).toLowerCase()] ?? 'application/octet-stream',
        'content-length': body.length,
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      });
      response.end(request.method === 'HEAD' ? undefined : body);
    } catch (error) {
      console.error('Static server error:', error);
      if (!response.headersSent) response.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
      response.end('Internal error');
    }
  });
  await new Promise((resolveListen, rejectListen) => {
    server.once('error', error => rejectListen(new Error('Static server failed to listen', { cause: error })));
    server.listen(port, host, () => resolveListen());
  });
  const address = server.address();
  const actualPort = typeof address === 'object' && address ? address.port : port;
  return {
    server,
    url: `http://${host}:${actualPort}/`,
    close: () =>
      new Promise((resolveClose, rejectClose) => {
        server.close(error => (error ? rejectClose(error) : resolveClose()));
        server.closeAllConnections();
      }),
  };
}

const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename);
if (invokedDirectly) {
  const requestedPort = Number(process.env.PORT ?? 4173);
  if (!Number.isInteger(requestedPort) || requestedPort < 0 || requestedPort > 65535) {
    throw new Error(`Invalid PORT: ${process.env.PORT}`);
  }
  const server = await createStaticServer({ port: requestedPort });
  console.log(`Scoper Panzer: ${server.url} (Ctrl+C per fermare)`);
  process.on('SIGINT', async () => {
    await server.close();
    process.exit(0);
  });
}
