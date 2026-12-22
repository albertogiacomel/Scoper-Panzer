// Live verification of the public deployment with Playwright + installed Edge (headless).
// Usage: node scripts/live-check.js [url]   (default https://panzer.giacomel.info/)
import { chromium } from 'playwright';
import { findEdge } from './edge.js';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const artifacts = join(root, 'artifacts');
const url = process.argv[2] ?? 'https://panzer.giacomel.info/';

function assert(condition, message) {
  if (!condition) throw new Error(`ASSERTION FAILED: ${message}`);
}

const browserPath = findEdge();
await mkdir(artifacts, { recursive: true });
const report = {
  startedAt: new Date().toISOString(),
  url,
  browser: browserPath,
  consoleErrors: [],
  pageErrors: [],
  failedRequests: [],
  externalRequests: [],
  checks: [],
};

const browser = await chromium.launch({ executablePath: browserPath, headless: true });
let failed = false;
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on('console', message => {
  if (message.type() === 'error') report.consoleErrors.push(message.text());
});
page.on('pageerror', error => report.pageErrors.push(String(error)));
page.on('requestfailed', request => report.failedRequests.push(`${request.method()} ${request.url()} ${request.failure()?.errorText ?? ''}`));
const pageOrigin = new URL(url).origin;
page.on('request', request => {
  const requestUrl = request.url();
  if (!requestUrl.startsWith(pageOrigin) && !requestUrl.startsWith('data:') && !requestUrl.startsWith('blob:')) report.externalRequests.push(requestUrl);
});

function check(label, detail = '') {
  report.checks.push({ label, detail, ok: true });
  console.log(`PASS ${label}${detail ? ` — ${detail}` : ''}`);
}

try {
  const response = await page.goto(url, { waitUntil: 'load', timeout: 30000 });
  assert(response, 'navigation must return a response');
  const status = response.status();
  assert(status === 200, `HTTP status should be 200, got ${status}`);
  const headers = response.headers();
  check('HTTPS response', `status=${status}, content-type=${headers['content-type'] ?? 'n/a'}, server=${headers.server ?? 'n/a'}`);

  await page.waitForFunction(() => window.__scoperReady === true, undefined, { timeout: 15000 });
  const boot = await page.evaluate(() => ({
    title: document.title,
    lang: document.documentElement.lang,
    ready: window.__scoperReady === true,
    debugHook: typeof window.__scoperDebug,
    startVisible: !document.getElementById('overlay-start').hidden,
    startLabel: document.getElementById('btn-start').textContent?.trim(),
    startDisabled: document.getElementById('btn-start').disabled,
    canvas: (() => {
      const rect = document.getElementById('game').getBoundingClientRect();
      return { width: Math.round(rect.width), height: Math.round(rect.height) };
    })(),
    bootErrorHidden: document.getElementById('boot-error').hidden,
  }));
  assert(boot.title === 'Scoper Panzer — svela i panzer nascosti', `title mismatch: ${boot.title}`);
  assert(boot.ready && boot.bootErrorHidden, 'boot must succeed without error banner');
  assert(boot.debugHook === 'undefined', 'debug hook must not exist off localhost');
  assert(boot.startVisible && !boot.startDisabled && /Inizia la missione/i.test(boot.startLabel ?? ''), `start CTA not ready: ${boot.startLabel}`);
  check('boot live', `title="${boot.title}", lang=${boot.lang}, canvas=${boot.canvas.width}×${boot.canvas.height}, debugHook=${boot.debugHook}`);

  const requests = await page.evaluate(() => performance.getEntriesByType('resource').map(entry => entry.name));
  const sameOrigin = requests.every(requestUrl => new URL(requestUrl).hostname === new URL(url).hostname);
  assert(sameOrigin, `all resources must be same-origin: ${requests.join(', ')}`);
  assert(report.externalRequests.length === 0, `external requests: ${report.externalRequests.join(' | ')}`);
  check('same-origin assets', `${requests.length} resources, all on ${new URL(url).hostname}`);

  await page.click('#btn-start');
  await page.waitForTimeout(900);
  const playing = await page.evaluate(() => {
    const canvas = document.getElementById('game');
    const ctx = canvas.getContext('2d');
    const sample = ctx ? ctx.getImageData(0, 0, Math.min(canvas.width, 64), Math.min(canvas.height, 64)).data : new Uint8ClampedArray();
    const nonUniform = new Set();
    for (let i = 0; i < sample.length; i += 4) nonUniform.add(`${sample[i]},${sample[i + 1]},${sample[i + 2]},${sample[i + 3]}`);
    const rect = canvas.getBoundingClientRect();
    return {
      startHidden: document.getElementById('overlay-start').hidden,
      pauseHidden: document.getElementById('overlay-pause').hidden,
      overHidden: document.getElementById('overlay-over').hidden,
      hudWave: document.getElementById('hud-wave').textContent?.trim(),
      hudVite: document.getElementById('hud-vite').textContent?.trim(),
      canvas: { width: Math.round(rect.width), height: Math.round(rect.height), colors: nonUniform.size },
      settingsKey: localStorage.getItem('ag-games:scoper-panzer:settings:v1'),
      progressKey: localStorage.getItem('ag-games:scoper-panzer:progress:v1'),
    };
  });
  assert(playing.startHidden && playing.pauseHidden && playing.overHidden, 'start overlay hides and game overlays stay hidden after start');
  assert(playing.hudWave === '1', `wave HUD should be 1, got ${playing.hudWave}`);
  const hearts = (playing.hudVite.match(/♥/g) ?? []).length;
  assert(hearts === 4, `lives HUD should show 4 hearts, got "${playing.hudVite}"`);
  assert(playing.canvas.colors > 4, `canvas should render non-uniform content, colors=${playing.canvas.colors}`);
  check('start run live', `startHidden=${playing.startHidden}, wave=${playing.hudWave}, vite=${playing.hudVite}, canvas=${playing.canvas.width}×${playing.canvas.height}, distinctColors=${playing.canvas.colors}`);

  await page.screenshot({ path: join(artifacts, 'live-playing.png') });
  report.screenshot = join(artifacts, 'live-playing.png');

  const origin = new URL(url).origin;
  assert(report.consoleErrors.length === 0, `console errors: ${report.consoleErrors.join(' | ')}`);
  assert(report.pageErrors.length === 0, `page errors: ${report.pageErrors.join(' | ')}`);
  assert(report.failedRequests.length === 0, `failed requests: ${report.failedRequests.join(' | ')}`);
  check('clean live run', `no console/page errors, no failed requests (origin ${origin})`);

  report.ok = true;
} catch (error) {
  failed = true;
  report.ok = false;
  report.error = error instanceof Error ? `${error.message}\n${error.stack ?? ''}` : String(error);
  console.error(`LIVE CHECK FAILED: ${error instanceof Error ? error.message : String(error)}`);
  try {
    await page.screenshot({ path: join(artifacts, 'live-failure.png') });
  } catch (captureError) {
    console.error('Could not capture live failure screenshot:', captureError);
  }
} finally {
  report.finishedAt = new Date().toISOString();
  await writeFile(join(artifacts, 'live-report.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  await browser.close().catch(() => {});
}
if (failed) process.exitCode = 1;
