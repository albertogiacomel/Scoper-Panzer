// Regression tests for the dependency-free static server used by dev and the browser test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStaticServer } from '../scripts/serve.js';

async function startServer() {
  const root = await mkdtemp(join(tmpdir(), 'scoper-serve-'));
  await writeFile(join(root, 'index.html'), '<!doctype html><title>root</title>', 'utf8');
  await writeFile(join(root, 'app.js'), 'export const answer = 42;\n', 'utf8');
  await mkdir(join(root, 'sub'));
  await writeFile(join(root, 'sub', 'index.html'), '<!doctype html><title>sub</title>', 'utf8');
  const server = await createStaticServer({ root });
  return { root, server };
}

test('serves files with MIME types, HEAD without body and directory indexes', async () => {
  const { root, server } = await startServer();
  try {
    const index = await fetch(server.url);
    assert.equal(index.status, 200);
    assert.match(index.headers.get('content-type') ?? '', /^text\/html/);
    assert.match(await index.text(), /<title>root<\/title>/);

    const script = await fetch(new URL('app.js', server.url));
    assert.equal(script.status, 200);
    assert.match(script.headers.get('content-type') ?? '', /^text\/javascript/);

    const head = await fetch(server.url, { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.ok(Number(head.headers.get('content-length')) > 0);
    assert.equal(await head.text(), '');

    const sub = await fetch(new URL('sub/', server.url));
    assert.equal(sub.status, 200);
    assert.match(await sub.text(), /<title>sub<\/title>/);

    const subNoSlash = await fetch(new URL('sub', server.url));
    assert.equal(subNoSlash.status, 200);
    assert.match(await subNoSlash.text(), /<title>sub<\/title>/);
  } finally {
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('rejects bad methods, malformed paths, traversal and missing files', async () => {
  const { root, server } = await startServer();
  try {
    const post = await fetch(server.url, { method: 'POST' });
    assert.equal(post.status, 405);
    assert.equal(post.headers.get('allow'), 'GET, HEAD');

    const malformed = await fetch(new URL('/%E0%A4%A', server.url));
    assert.equal(malformed.status, 400);

    const nullByte = await fetch(new URL('/%00', server.url));
    assert.equal(nullByte.status, 400);

    const traversal = await fetch(new URL('/..%2f..%2fsecret.txt', server.url));
    assert.equal(traversal.status, 403);

    const missing = await fetch(new URL('missing.txt', server.url));
    assert.equal(missing.status, 404);
  } finally {
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
});
