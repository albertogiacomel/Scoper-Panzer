// Build: verify vendored kit, type-check/bundle TS to dist/js, copy static assets, enforce static budget.
import { cp, mkdir, rm, readFile, readdir, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve, join, relative, sep } from 'node:path';
import { spawnSync, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { availableParallelism } from 'node:os';
import { createRequire } from 'node:module';

const root = resolve(import.meta.dirname, '..');
const dist = join(root, 'dist');
const STATIC_BUDGET_BYTES = 600_000;
const require = createRequire(import.meta.url);
const tscBin = require.resolve('typescript/bin/tsc');
const execFileAsync = promisify(execFile);

function run(args) {
  const result = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit', encoding: 'utf8' });
  if (result.error) throw new Error(`Command failed: node ${args.join(' ')}`, { cause: result.error });
  if (result.status !== 0) throw new Error(`Command failed (${result.status}): node ${args.join(' ')}`);
}

run(['scripts/vendor-kit.js', '--check']);

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });

run([tscBin, '-p', 'tsconfig.json']);

for (const file of ['index.html', 'styles.css', 'icon.svg', 'apple-touch-icon.png', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png']) {
  await cp(join(root, file), join(dist, file));
}
await cp(join(root, 'vendor', 'videogames-kit'), join(dist, 'vendor', 'videogames-kit'), { recursive: true });

async function collect(directory, prefix = '') {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = prefix + entry.name;
    if (entry.isDirectory()) files.push(...await collect(join(directory, entry.name), path + '/'));
    else if (entry.isFile()) files.push(path);
  }
  return files.sort();
}

const files = await collect(dist);
const entries = await Promise.all(files.map(async file => {
  const full = join(dist, ...file.split('/'));
  const [info, data] = await Promise.all([stat(full), readFile(full)]);
  return { file, full, size: info.size, data };
}));

const hash = createHash('sha256');
let total = 0;
for (const entry of entries) {
  total += entry.size;
  hash.update(entry.file + '\0');
  hash.update(entry.data);
}
if (total > STATIC_BUDGET_BYTES) {
  throw new Error(`Static game exceeds budget: ${total} bytes > ${STATIC_BUDGET_BYTES} bytes`);
}

// Syntax-check every emitted JS file with a bounded worker pool (process spawn is the bottleneck).
const jsFiles = entries.filter(entry => entry.file.endsWith('.js'));
const workerCount = Math.max(1, Math.min(jsFiles.length, availableParallelism(), 8));
const failures = [];
let next = 0;
async function worker() {
  while (next < jsFiles.length) {
    const entry = jsFiles[next++];
    try {
      await execFileAsync(process.execPath, ['--check', entry.full], { encoding: 'utf8' });
    } catch (error) {
      failures.push(`${entry.file}: ${error.stderr ?? error.message}`);
    }
  }
}
await Promise.all(Array.from({ length: workerCount }, worker));
if (failures.length) throw new Error(`Syntax check failed:\n${failures.join('\n')}`);

const html = await readFile(join(dist, 'index.html'), 'utf8');
if (/<(?:script|link|img|iframe)[^>]+(?:src|href)=["'](?:https?:)?\/\//i.test(html)) {
  throw new Error('index.html must not load external scripts, stylesheets or media');
}
const preview = files.filter(file => file.startsWith('js/') || file.endsWith('.html') || file.endsWith('.css'));
console.log(
  `Build verified: ${files.length} static files, ${total} bytes (${preview.length} app files), budget ${STATIC_BUDGET_BYTES} bytes`,
);
console.log(`  dist entrypoint: ${relative(root, join(dist, 'index.html')).split(sep).join('/')} · sha256 ${hash.digest('hex').slice(0, 16)}`);
