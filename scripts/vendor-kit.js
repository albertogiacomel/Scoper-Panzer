// Vendors the pinned @albertogiacomel/videogames-kit runtime into vendor/videogames-kit.
// Usage: node scripts/vendor-kit.js --write | --check   (KIT_SOURCE overrides the source folder)
import { readFile, writeFile, mkdir, rm, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve, join } from 'node:path';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const kitRoot = resolve(process.env.KIT_SOURCE ?? join(root, '..', 'videogames-kit'));
const target = join(root, 'vendor', 'videogames-kit');
const write = process.argv.includes('--write');
const check = process.argv.includes('--check') || !write;

const INCLUDE = [/^src\/[a-z0-9-]+\.(?:js|d\.ts)$/i, /^styles\/[a-z0-9-]+\.css$/i];

async function listFiles(directory, prefix = '') {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = prefix + entry.name;
    if (entry.isDirectory()) files.push(...await listFiles(join(directory, entry.name), path + '/'));
    else if (entry.isFile() && INCLUDE.some(pattern => pattern.test(path))) files.push(path);
  }
  return files.sort();
}

const sha256 = data => createHash('sha256').update(data).digest('hex');

function sourceMeta() {
  try {
    const git = (...args) => execFileSync('git', ['-C', kitRoot, ...args], { encoding: 'utf8' }).trim();
    const commit = git('rev-parse', 'HEAD');
    const dirty = git('status', '--porcelain', '--', 'src', 'styles').length > 0;
    return { repository: 'albertogiacomel/videogames-kit', commit, dirty };
  } catch (error) {
    throw new Error('Cannot read videogames-kit git provenance: ' + error.message);
  }
}

if (write) {
  if (!existsSync(join(kitRoot, 'package.json'))) {
    throw new Error(`videogames-kit source not found at ${kitRoot} (set KIT_SOURCE)`);
  }
  const source = sourceMeta();
  if (source.dirty) throw new Error('Refusing to vendor a dirty videogames-kit src/styles tree');
  const pkg = JSON.parse(await readFile(join(kitRoot, 'package.json'), 'utf8'));
  const files = await listFiles(kitRoot);
  if (!files.length) throw new Error(`No kit files found in ${kitRoot}`);
  await rm(target, { recursive: true, force: true });
  for (const path of files) {
    const destination = join(target, ...path.split('/'));
    await mkdir(resolve(destination, '..'), { recursive: true });
    await writeFile(destination, await readFile(join(kitRoot, ...path.split('/'))));
  }
  const manifest = {
    name: pkg.name,
    version: pkg.version,
    source,
    files: [],
  };
  for (const path of files) {
    const data = await readFile(join(target, ...path.split('/')));
    manifest.files.push({ path, bytes: data.length, sha256: sha256(data) });
  }
  await writeFile(join(target, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  console.log(`Vendored ${pkg.name}@${pkg.version}: ${files.length} files, source ${manifest.source.commit.slice(0, 12)} (dirty=${manifest.source.dirty}).`);
} else if (check) {
  if (!existsSync(target)) throw new Error('Vendored kit missing: run npm run sync:kit');
  const manifestPath = join(target, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  // The vendored manifest is self-contained: only compare with the kit source when it is present.
  if (existsSync(join(kitRoot, 'package.json'))) {
    const pkg = JSON.parse(await readFile(join(kitRoot, 'package.json'), 'utf8'));
    if (manifest.version !== pkg.version) throw new Error(`Vendored kit version ${manifest.version} != source ${pkg.version}: run npm run sync:kit`);
  }
  let total = 0;
  for (const file of manifest.files) {
    if (!INCLUDE.some(pattern => pattern.test(file.path))) throw new Error('Unexpected vendored path: ' + file.path);
    const data = await readFile(join(target, ...file.path.split('/')));
    if (data.length !== file.bytes || sha256(data) !== file.sha256) throw new Error('Vendored kit drift: ' + file.path + ' — run npm run sync:kit');
    total += data.length;
  }
  const present = (await listFiles(target)).filter(path => path !== 'manifest.json');
  const known = new Set(manifest.files.map(file => file.path));
  for (const path of present) if (!known.has(path)) throw new Error('Unmanaged vendored file: ' + path);
  console.log(`PASS videogames-kit ${manifest.version}: ${manifest.files.length} files verified (${total} bytes), source ${manifest.source.commit.slice(0, 12)}`);
}
