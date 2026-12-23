// End-to-end browser verification for Scope Panzer using Playwright + installed Edge (headless).
import { chromium } from 'playwright';
import { createStaticServer } from './serve.js';
import { findEdge } from './edge.js';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const artifacts = join(root, 'artifacts');
const VIEW_W = 960;
const VIEW_H = 600;

function assert(condition, message) {
  if (!condition) throw new Error(`ASSERTION FAILED: ${message}`);
}

const results = [];
function pass(label, detail = '') {
  results.push({ label, detail, ok: true });
  console.log(`PASS ${label}${detail ? ` — ${detail}` : ''}`);
}

const browserPath = findEdge();
const server = await createStaticServer({ root: join(root, 'dist') });
await mkdir(artifacts, { recursive: true });

const report = {
  startedAt: new Date().toISOString(),
  browser: browserPath,
  url: server.url,
  viewport: { width: 1280, height: 800 },
  layout: [],
  screenshots: [],
  results,
  consoleErrors: [],
  pageErrors: [],
  badResponses: [],
  externalRequests: [],
};

const browser = await chromium.launch({ executablePath: browserPath, headless: true });
let failed = false;
let context;
let page;

async function shot(name) {
  const path = join(artifacts, name);
  await page.screenshot({ path });
  report.screenshots.push(path);
  return path;
}

function snapshot() {
  return page.evaluate(() => window.__scoperDebug.snapshot());
}

async function waitFor(predicate, timeoutMs, label) {
  const started = Date.now();
  let last;
  while (Date.now() - started < timeoutMs) {
    last = await snapshot();
    if (predicate(last)) return last;
    await page.waitForTimeout(80);
  }
  throw new Error(`Timeout (${timeoutMs}ms) waiting for ${label}; last state: ${JSON.stringify(last)}`);
}

async function measureLayout(target, expectedHud, expectedGuide, label) {
  return target.evaluate(
    (args) => {
      const rects = selector => [...document.querySelectorAll(selector)].map(node => {
        const rect = node.getBoundingClientRect();
        return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height };
      });
      const hud = rects('.sp-hud-grid > .sp-stat');
      const clipped = [...document.querySelectorAll('.sp-shell *')]
        .filter(node => node instanceof HTMLElement || node instanceof SVGElement)
        .filter(node => {
          if (node.closest('[hidden]') || node.closest('.sp-overlay') || node.closest('dialog:not([open])')) return false;
          const rect = node.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0 && (rect.left < -1 || rect.right > window.innerWidth + 1);
        })
        .map(node => node.className || node.tagName)
        .slice(0, 5);
      const canvas = document.getElementById('game').getBoundingClientRect();
      const spread = values => Math.max(...values) - Math.min(...values);
      const columns = selector => getComputedStyle(document.querySelector(selector)).gridTemplateColumns.split(' ').filter(Boolean).length;
      return {
        viewport: { width: window.innerWidth, height: window.innerHeight },
        docWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        hudCount: hud.length,
        hudColumns: columns('.sp-hud-grid'),
        hudWidthSpread: Math.round(spread(hud.map(rect => rect.width)) * 10) / 10,
        hudRowTops: [...new Set(hud.map(rect => Math.round(rect.top)))].length,
        clipped,
        canvas: { left: Math.round(canvas.left), right: Math.round(canvas.right), width: Math.round(canvas.width), height: Math.round(canvas.height) },
        expected: args,
      };
    },
    { hud: expectedHud, label },
  );
}

function checkLayout(metrics, expectedHud, label) {
  assert(metrics.hudCount === 6, `${label}: expected 6 HUD cells, got ${metrics.hudCount}`);
  assert(metrics.hudColumns === expectedHud, `${label}: expected ${expectedHud} HUD columns, got ${metrics.hudColumns}`);
  assert(metrics.hudWidthSpread <= 1, `${label}: HUD columns unequal (${metrics.hudWidthSpread}px spread)`);
  assert(metrics.docWidth <= metrics.clientWidth + 1, `${label}: horizontal overflow ${metrics.docWidth} > ${metrics.clientWidth}`);
  assert(metrics.clipped.length === 0, `${label}: elements outside viewport: ${metrics.clipped.join(', ')}`);
  assert(metrics.canvas.left >= 0 && metrics.canvas.right <= metrics.clientWidth + 1, `${label}: canvas exceeds viewport`);
  report.layout.push(metrics);
  pass(`layout ${label}`, `${metrics.viewport.width}px → HUD ${metrics.hudColumns} col × ${metrics.hudRowTops} riga/e, no overflow`);
}

async function aimPoint(worldX, worldY) {
  const info = await page.evaluate(
    ([wx, wy]) => {
      const canvas = document.getElementById('game');
      const rect = canvas.getBoundingClientRect();
      const camera = window.__scoperDebug.snapshot().camera;
      return { rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height }, camera };
    },
    [worldX, worldY],
  );
  const viewX = worldX - info.camera.x + VIEW_W / 2;
  const viewY = worldY - info.camera.y + VIEW_H / 2;
  return {
    x: info.rect.left + (viewX / VIEW_W) * info.rect.width,
    y: info.rect.top + (viewY / VIEW_H) * info.rect.height,
    onScreen: viewX > 4 && viewX < VIEW_W - 4 && viewY > 4 && viewY < VIEW_H - 4,
  };
}

async function spawnDeathPack() {
  await page.evaluate(() => {
    const debug = window.__scoperDebug;
    const offsets = [
      [140, 0],
      [-140, 0],
      [0, 140],
      [0, -140],
      [110, 110],
      [-110, -110],
    ];
    for (const [dx, dy] of offsets) debug.spawn('scout', dx, dy, true);
  });
}

async function dieAndWait(label) {
  await spawnDeathPack();
  const state = await waitFor(snapshot => snapshot.phase === 'over' && snapshot.overlays.over === false, 30000, label);
  assert(state.status === 'gameover', `${label}: simulation status should be gameover`);
  return state;
}

try {
  context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    locale: 'it-IT',
    colorScheme: 'light',
    reducedMotion: 'no-preference',
  });
  page = await context.newPage();
  const origin = new URL(server.url).origin;

  page.on('console', message => {
    if (message.type() === 'error') report.consoleErrors.push(message.text());
  });
  page.on('pageerror', error => report.pageErrors.push(String(error)));
  page.on('request', request => {
    const url = request.url();
    if (!url.startsWith(origin) && !url.startsWith('data:') && !url.startsWith('blob:')) report.externalRequests.push(url);
  });
  page.on('response', response => {
    if (response.status() >= 400) report.badResponses.push(`${response.status()} ${response.url()}`);
  });

  // ---- 1. Boot & start overlay ------------------------------------------
  const bootStart = Date.now();
  await page.goto(server.url, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__scoperReady === true, undefined, { timeout: 15000 });
  report.bootMs = Date.now() - bootStart;
  pass('boot', `window.__scoperReady in ${report.bootMs} ms`);

  const initial = await snapshot();
  assert(initial.phase === 'menu', 'boot phase must be menu');
  assert(initial.overlays.start === false && initial.overlays.pause === true && initial.overlays.over === true, 'only start overlay visible');
  assert(initial.saveStatus === 'persistent' || initial.saveStatus === 'empty', `unexpected save status ${initial.saveStatus}`);
  const title = await page.title();
  assert(title.includes('Scope Panzer'), `document title: ${title}`);
  const startVisibleText = await page.locator('#btn-start').innerText();
  assert(/Inizia la missione/i.test(startVisibleText), `start button text: ${startVisibleText}`);
  const startDisabled = await page.locator('#btn-start').isDisabled();
  assert(!startDisabled, 'start button must be enabled after boot');
  pass('start overlay', `title="${title}", save=${initial.saveStatus}, CTA="${startVisibleText.trim()}"`);
  await shot('01-start-1280.png');

  // ---- 2. Layout across breakpoints -------------------------------------
  const m1280 = await measureLayout(page, 6, 'desktop');
  checkLayout(m1280, 6, '1280×800');
  assert(m1280.hudRowTops === 1, '1280: 6 HUD cells in one row');

  // Help dialog: the how-to-play guide opens from "Aiuto" with 4 equal cards.
  await page.click('#btn-help');
  await page.waitForTimeout(200);
  const help = await page.evaluate(() => {
    const dialog = document.getElementById('help-dialog');
    const rect = dialog.getBoundingClientRect();
    const cards = [...dialog.querySelectorAll('.sp-guide-card')].map(node => node.getBoundingClientRect());
    const spread = values => Math.max(...values) - Math.min(...values);
    return {
      open: dialog.open,
      modal: dialog.matches(':modal'),
      cards: cards.length,
      columns: getComputedStyle(dialog.querySelector('.sp-guide-grid')).gridTemplateColumns.split(' ').filter(Boolean).length,
      cardSpread: Math.round(spread(cards.map(card => card.width)) * 10) / 10,
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      viewport: { width: window.innerWidth, height: window.innerHeight },
      docWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    };
  });
  assert(help.open && help.modal, 'help dialog should open as a modal');
  assert(help.cards === 5 && help.columns === 4, `help dialog should show 5 cards in 4 columns, got ${help.cards} cards / ${help.columns} columns`);
  assert(help.cardSpread <= 1, `help cards should be equal width (${help.cardSpread}px spread)`);
  assert(help.width <= help.viewport.width && help.height <= help.viewport.height, `help dialog must fit the viewport (${help.width}×${help.height})`);
  assert(help.docWidth <= help.clientWidth + 1, 'help dialog must not cause horizontal overflow');
  await shot('01b-help-dialog.png');
  pass('help dialog', `modal open, 5 card su ${help.columns} colonne uguali, dialog ${help.width}×${help.height} nel viewport`);
  await page.click('#help-dialog .ag-button');
  await page.waitForTimeout(150);
  assert(!(await page.evaluate(() => document.getElementById('help-dialog').open)), 'help dialog should close from its button');

  // ---- 2b. Original-rules card variant ----------------------------------
  const boardSnapshot = () => page.evaluate(() => window.__scoperDebug.board.snapshot());
  async function waitBoard(predicate, timeoutMs, label) {
    const started = Date.now();
    let last;
    while (Date.now() - started < timeoutMs) {
      last = await boardSnapshot();
      if (predicate(last)) return last;
      await page.waitForTimeout(80);
    }
    throw new Error(`Timeout (${timeoutMs}ms) waiting for ${label}; last board state: ${JSON.stringify(last)}`);
  }
  await page.click('#btn-start-board');
  await page.waitForTimeout(200);
  const boardOpen = await boardSnapshot();
  assert(boardOpen.open && boardOpen.mode === 'squad', 'board mode should open on squad selection');
  assert((await page.locator('#board-grid .sp-bcell').count()) === 24, 'board grid should show 24 cards');
  // Scenario selector: Battle is a 6x5 field, then back to Skirmish.
  await page.getByRole('button', { name: 'Battle 6×5', exact: true }).click();
  await page.waitForTimeout(120);
  const battleScenario = await boardSnapshot();
  assert(battleScenario.scenario === 'battle' && battleScenario.rows === 6 && battleScenario.cols === 5, 'Battle should be 6x5');
  assert((await page.locator('#board-grid .sp-bcell').count()) === 30, 'Battle should show 30 cards');
  await page.getByRole('button', { name: 'Skirmish 6×4', exact: true }).click();
  await page.waitForTimeout(120);
  const skirmishAgain = await boardSnapshot();
  assert(skirmishAgain.scenario === 'skirmish' && skirmishAgain.rows === 6 && skirmishAgain.cols === 4, 'Skirmish should be 6x4 again');
  // M9 Bazooka (3) + M3 Stuart (2) + M18 Hellcat (4) + M4 Sherman (3) = 12 points, 4 units.
  for (const index of [0, 2, 3, 4]) {
    await page.locator('#board-actions .sp-board-unit').nth(index).click();
  }
  const picked = await boardSnapshot();
  assert(picked.points === 12 && picked.selection.length === 4, `squad should be 12 points / 4 units, got ${picked.points}/${picked.selection.length}`);
  await page.locator('#board-actions .ag-button--primary').click(); // Schiera
  await page.waitForTimeout(120);
  const terrainStep = await boardSnapshot();
  assert(terrainStep.terrainHand === 1 && terrainStep.terrain.length === 0, 'terrain should be drawn before placement');
  await page.locator('#board-actions .sp-board-chip').first().click();
  await page.locator('#board-grid .sp-bcell.is-active').first().click();
  const afterTerrain = await boardSnapshot();
  assert(afterTerrain.terrainHand === 0 && afterTerrain.terrain.length === 1, 'the terrain card is placed by hand');
  await page.locator('#board-actions .ag-button--primary').click(); // Schiera unità
  await page.waitForTimeout(120);
  await page.locator('#board-actions .ag-button--primary').click(); // Inizia la battaglia
  await page.waitForTimeout(200);
  const playing = await boardSnapshot();
  assert(playing.phase === 'playing' && playing.turn === 'us', `battle should start on the American turn (${playing.phase}/${playing.turn})`);
  assert(playing.playerSquad.length === 4 && playing.enemySquad.length >= 1, 'both squads should be deployed');
  assert(playing.terrain.length === 2, `both armies should have placed 1 terrain card, got ${playing.terrain.length}`);
  assert(
    playing.cells.filter(cell => cell.unit && cell.unit.army === 'de').every(cell => cell.unit.revealed === false),
    'German units start hidden',
  );
  // The rules dialog explains the variant and closes cleanly.
  await page.click('#board-rules-btn');
  await page.waitForTimeout(120);
  const rulesOpen = await page.evaluate(() => {
    const dialog = document.getElementById('board-rules');
    return { open: dialog.open, cards: dialog.querySelectorAll('.sp-guide-card').length };
  });
  assert(rulesOpen.open && rulesOpen.cards === 7, `board rules dialog should show 7 cards, got ${rulesOpen.cards}`);
  await shot('18-board-rules.png');
  await page.click('#board-rules .ag-button');
  await page.waitForTimeout(120);
  assert(!(await page.evaluate(() => document.getElementById('board-rules').open)), 'board rules dialog should close');

  // Movement: swap two cards inside a fully controlled quadrant and confirm.
  await page.getByRole('button', { name: 'Movimento', exact: true }).click();
  await page.locator('#board-grid .sp-bcell.is-active').first().click();
  await page.waitForTimeout(120);
  const moveBefore = await boardSnapshot();
  assert(moveBefore.pending === 'move', `movement should open the quadrant arrangement (pending ${moveBefore.pending})`);
  const slots = page.locator('#board-actions .sp-board-slot');
  assert((await slots.count()) === 4, 'movement should list the 4 quadrant cards');
  const movableSlots = page.locator('#board-actions .sp-board-slot:not(.is-fixed)');
  assert((await movableSlots.count()) >= 2, 'movement should offer at least two movable slots');
  await movableSlots.nth(0).click();
  const movableCount = await movableSlots.count();
  const arrows = await page.locator('#board-grid .sp-bcell.is-reachable').count();
  const arrowState = await boardSnapshot();
  assert(arrows === movableCount - 1, `selected card should show an arrow on every other movable slot (${arrows}/${movableCount - 1})`);
  assert(arrowState.reachableCount === arrows, `debug reachable count should match the DOM (${arrowState.reachableCount}/${arrows})`);
  await shot('19-board-move.png');
  await movableSlots.nth(1).click();
  await page.locator('#board-actions .ag-button--primary').click(); // Conferma movimento
  await page.waitForTimeout(150);
  const afterMove = await boardSnapshot();
  assert(afterMove.pending === null || afterMove.pending === 'light', `movement should end the turn or offer a light attack (${afterMove.pending})`);
  if (afterMove.pending === 'light') {
    await page.getByRole('button', { name: 'Non sparare', exact: true }).click();
    await page.waitForTimeout(150);
  }
  const afterMoveTurn = await boardSnapshot();
  assert(afterMoveTurn.turn === 'de', `movement should hand the turn to the AI (${afterMoveTurn.turn})`);
  const afterMoveAi = await waitBoard(state => state.phase === 'playing' && state.turn === 'us', 10000, 'AI answer after movement');
  assert(afterMoveAi.logLength > moveBefore.logLength, 'movement and the AI answer should be logged');
  const aiFeedback = await page.evaluate(() => ({
    status: document.getElementById('board-status').textContent.trim(),
    traced: document.querySelectorAll('#board-grid .sp-bcell.is-last').length,
  }));
  assert(aiFeedback.status.length > 0, 'board status should describe the last event');
  assert(aiFeedback.traced > 0, `the AI action should be traced on the board, got ${aiFeedback.traced} cells`);

  // Exploration is still available: explore, confirm the optional move, let the AI answer.
  const exploreButton = page.getByRole('button', { name: 'Esplorazione', exact: true });
  assert(await exploreButton.isEnabled(), 'exploration should still be available after the AI turn');
  await exploreButton.click();
  await page.locator('#board-grid .sp-bcell.is-active').first().click();
  await page.waitForTimeout(150);
  const afterExplore = await boardSnapshot();
  if (afterExplore.pending === 'move') {
    await page.locator('#board-actions .ag-button--primary').click(); // Conferma movimento
  } else {
    assert(afterExplore.turn === 'de', 'exploration that finds no movable target should hand the turn over');
  }
  const afterAi = await waitBoard(state => state.phase === 'playing' && state.turn === 'us', 10000, 'AI answer');
  assert(afterAi.logLength > afterMoveAi.logLength, 'the AI should have played and logged its action');
  await shot('16-board.png');
  // Mobile: the 6x4 board keeps 4 columns and never overflows horizontally.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(150);
  const boardMobile = await page.evaluate(() => ({
    columns: getComputedStyle(document.querySelector('.sp-board-grid')).gridTemplateColumns.split(' ').filter(Boolean).length,
    docWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  assert(boardMobile.columns === 4, `board should keep 4 columns on mobile, got ${boardMobile.columns}`);
  assert(boardMobile.docWidth <= boardMobile.clientWidth + 1, `board mobile overflow ${boardMobile.docWidth} > ${boardMobile.clientWidth}`);
  await shot('17-board-mobile.png');
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(150);
  // Full battle simulation: deterministic setup, every AI action, then the end overlay.
  await page.evaluate(() => {
    window.__scoperDebug.board.open(42);
    window.__scoperDebug.board.fastForward();
  });
  await page.waitForTimeout(150);
  const finished = await boardSnapshot();
  assert(finished.phase === 'over', `fast-forward should finish the battle, got ${finished.phase}`);
  assert(finished.logLength > 10, 'the simulated battle should log several actions');
  assert(!(await page.locator('#board-result').isHidden()), 'result overlay should be visible after the battle');
  await shot('20-board-end.png');
  await page.click('#board-menu');
  await page.waitForTimeout(150);
  const boardExited = await boardSnapshot();
  assert(boardExited.open === false, 'board mode should close from its menu button');
  assert(
    await page.evaluate(() => !document.getElementById('stage-panel').hidden && !document.getElementById('hud-panel').hidden),
    'arcade panels should come back after leaving the board',
  );
  pass('board variant', `squad 12 pt, rules dialog, movement swap + confirm, exploration + AI answers, mobile 4 columns, board menu returns to arcade`);

  // ---- 2c. Hotseat: two human players with hand-off screens ----------------
  await page.click('#btn-start-hotseat');
  await page.waitForTimeout(200);
  let hotseat = await boardSnapshot();
  assert(hotseat.open && hotseat.hotseat === true && hotseat.viewArmy === 'us', 'hotseat should start with the American setup');
  for (const index of [0, 2, 3, 4]) await page.locator('#board-actions .sp-board-unit').nth(index).click();
  await page.locator('#board-actions .ag-button--primary').click(); // Schiera
  await page.waitForTimeout(120);
  await page.locator('#board-actions .sp-board-chip').first().click();
  await page.locator('#board-grid .sp-bcell.is-active').first().click();
  await page.locator('#board-actions .ag-button--primary').click(); // Schiera unità
  await page.waitForTimeout(120);
  await page.locator('#board-actions .ag-button--primary').click(); // Inizia (deployment US)
  await page.waitForTimeout(150);
  hotseat = await boardSnapshot();
  assert(!(await page.locator('#board-handoff').isHidden()), 'hand-off should cover the board after the American deployment');
  assert(hotseat.setupArmy === 'de', 'setup should pass to the German player');
  await page.click('#board-handoff-btn');
  await page.waitForTimeout(150);
  hotseat = await boardSnapshot();
  assert(hotseat.viewArmy === 'de' && hotseat.mode === 'squad', 'the German player picks the squad next');
  for (const index of [0, 2, 3]) await page.locator('#board-actions .sp-board-unit').nth(index).click();
  await page.locator('#board-actions .ag-button--primary').click(); // Schiera
  await page.waitForTimeout(120);
  await page.locator('#board-actions .sp-board-chip').first().click();
  await page.locator('#board-grid .sp-bcell.is-active').first().click();
  await page.locator('#board-actions .ag-button--primary').click(); // Schiera unità
  await page.waitForTimeout(120);
  await page.locator('#board-actions .ag-button--primary').click(); // Inizia (deployment DE)
  await page.waitForTimeout(150);
  hotseat = await boardSnapshot();
  assert(hotseat.phase === 'playing' && hotseat.turn === 'us', 'the battle starts after both deployments');
  assert(!(await page.locator('#board-handoff').isHidden()), 'hand-off before the first turn');
  await page.click('#board-handoff-btn');
  await page.waitForTimeout(150);
  // American turn: move, confirm, hand over to the German player.
  await page.getByRole('button', { name: 'Movimento', exact: true }).click();
  await page.locator('#board-grid .sp-bcell.is-active').first().click();
  await page.waitForTimeout(120);
  await page.locator('#board-actions .ag-button--primary').click(); // Conferma movimento
  await page.waitForTimeout(150);
  if ((await boardSnapshot()).pending === 'light') {
    await page.getByRole('button', { name: 'Non sparare', exact: true }).click();
    await page.waitForTimeout(150);
  }
  hotseat = await boardSnapshot();
  assert(hotseat.turn === 'de' && hotseat.hotseat === true, 'hotseat alternates without any AI');
  assert(!(await page.locator('#board-handoff').isHidden()), 'hand-off after the turn ends');
  await page.click('#board-handoff-btn');
  await page.waitForTimeout(150);
  hotseat = await boardSnapshot();
  assert(hotseat.viewArmy === 'de', 'the German player now sees the board');
  await shot('21-board-hotseat.png');
  await page.click('#board-menu');
  await page.waitForTimeout(150);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(120);
  checkLayout(await measureLayout(page, 2, 'mobile-390'), 2, '390×844');
  await shot('02-start-390.png');

  await page.setViewportSize({ width: 320, height: 640 });
  await page.waitForTimeout(120);
  checkLayout(await measureLayout(page, 2, 'mobile-320'), 2, '320×640');
  await shot('03-start-320.png');

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(150);

  // ---- 3. Start run, move, shoot, pulse ----------------------------------
  await page.click('#btn-start');
  let state = await waitFor(snapshot => snapshot.phase === 'playing' && snapshot.overlays.start === true, 3000, 'run start');
  assert(state.hp === 4 && state.wave === 1 && state.score === 0, 'fresh run must start at full HP, wave 1, score 0');
  pass('start run', `hp ${state.hp}/${state.maxHp}, wave ${state.wave}, remaining ${state.remaining}`);

  // Help during a run pauses without the manual pause overlay, then resumes.
  await page.click('#btn-help');
  await page.waitForTimeout(150);
  const helpPaused = await snapshot();
  assert(helpPaused.reasons.includes('help'), `help should pause the lifecycle, reasons=[${helpPaused.reasons.join(',')}]`);
  assert(helpPaused.overlays.pause === true, 'help must not show the manual pause overlay');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  const helpResumed = await snapshot();
  assert(!helpResumed.reasons.includes('help'), `help reason should clear on close, reasons=[${helpResumed.reasons.join(',')}]`);
  assert(helpResumed.overlays.pause === true, 'no pause overlay after closing help');
  pass('help pauses and resumes', `reasons while open=[help], after close=[${helpResumed.reasons.join(',')}]`);

  const beforeMove = await snapshot();
  await page.keyboard.down('KeyD');
  await page.waitForTimeout(500);
  await page.keyboard.up('KeyD');
  const afterMoveD = await snapshot();
  assert(afterMoveD.x - beforeMove.x > 50, `moving right with D: ${beforeMove.x} → ${afterMoveD.x}`);
  await page.keyboard.down('KeyA');
  await page.waitForTimeout(480);
  await page.keyboard.up('KeyA');
  const afterMoveA = await snapshot();
  assert(afterMoveA.x < afterMoveD.x - 40, `moving left with A: ${afterMoveD.x} → ${afterMoveA.x}`);
  pass('keyboard movement', `D +${(afterMoveD.x - beforeMove.x).toFixed(1)}px, A ${(afterMoveA.x - afterMoveD.x).toFixed(1)}px`);

  const trackState = await snapshot();
  assert(trackState.tracks > 0, `tank tracks should be recorded while moving, got ${trackState.tracks}`);
  const perf = await page.evaluate(() => window.__scoperDebug.bench(120));
  assert(perf.avgMs < 16, `render should stay within the 60 fps budget, got ${perf.avgMs} ms/frame`);
  pass('tracks + render benchmark', `tracks=${trackState.tracks}, render avg ${perf.avgMs} ms/frame su ${perf.frames} frame, texture una tantum ${perf.textureMs} ms`);

  const canvasBox = await page.locator('#game').boundingBox();
  assert(canvasBox && canvasBox.width > 600, 'canvas should be visible at desktop size');
  await page.mouse.move(canvasBox.x + canvasBox.width * 0.62, canvasBox.y + canvasBox.height * 0.5);
  await page.mouse.down();
  await page.waitForTimeout(300);
  await page.mouse.up();
  state = await snapshot();
  assert(state.shots >= 1, `mouse click should fire at least once (shots=${state.shots})`);
  pass('mouse aim + fire', `shots=${state.shots}, bullets in flight=${state.bullets}`);

  await page.keyboard.press('KeyE');
  await page.waitForTimeout(140);
  state = await snapshot();
  assert(state.pulseCooldown > 4, `E should trigger sonar (cooldown=${state.pulseCooldown})`);
  const sonarNote = await page.locator('#sonar-status').innerText();
  assert(/ricarica/i.test(sonarNote), `sonar status should show recharge, got "${sonarNote}"`);
  pass('sonar pulse', `cooldown=${state.pulseCooldown}s, status="${sonarNote.trim()}"`);

  // ---- 4. Scripted visible target: aim, kill, score ----------------------
  await page.evaluate(() => {
    window.__scoperDebug.spawn('panzer', 190, -70, true);
    window.__scoperDebug.spawn('scout', 150, 10, true);
    window.__scoperDebug.spawn('corazzato', -170, -60, true);
  });
  await page.waitForTimeout(140);
  state = await snapshot();
  const target = state.enemies
    .filter(enemy => enemy.revealed)
    .map(enemy => ({ ...enemy, distance: Math.hypot(enemy.x - state.x, enemy.y - state.y) }))
    .sort((a, b) => a.distance - b.distance)[0];
  assert(target, 'debug spawn should create revealed enemies');
  await shot('04-playing.png');
  pass('battlefield screenshot', `target ${target.kind}#${target.id} at ${target.distance.toFixed(0)}px, enemies=${state.enemies.length}`);

  // Environment levels: waves cycle through six different settings.
  const envIds = [];
  const envGrounds = [];
  for (let wave = 1; wave <= 6; wave += 1) {
    await page.evaluate(n => window.__scoperDebug.setWave(n), wave);
    await page.waitForTimeout(120);
    const env = await snapshot();
    envIds.push(env.environment);
    const ground = await page.evaluate(() => {
      const canvas = document.getElementById('game');
      const ctx = canvas.getContext('2d');
      const data = ctx.getImageData(6, canvas.height - 26, 20, 20).data;
      let r = 0, g = 0, b = 0;
      for (let i = 0; i < data.length; i += 4) {
        r += data[i];
        g += data[i + 1];
        b += data[i + 2];
      }
      const n = data.length / 4;
      return `${Math.round(r / n)},${Math.round(g / n)},${Math.round(b / n)}`;
    });
    envGrounds.push(ground);
    await shot(`15-env-${wave}-${env.environment}.png`);
  }
  assert(new Set(envIds).size === 6, `six distinct environments expected, got ${envIds.join(', ')}`);
  assert(new Set(envGrounds).size >= 5, `ground colours should differ per environment, got ${envGrounds.join(' | ')}`);
  await page.evaluate(() => window.__scoperDebug.setWave(1));
  pass('environment levels', `ondate 1-6 → ${envIds.join(', ')} · terreni distinti ${new Set(envGrounds).size}/6`);

  const beforeKill = state;
  const targetId = target.id;
  let aim = await aimPoint(target.x, target.y);
  assert(aim.onScreen, 'spawned target must be on screen');
  await page.mouse.move(aim.x, aim.y);
  await page.mouse.down();
  let killed = false;
  for (let i = 0; i < 60; i += 1) {
    const current = await snapshot();
    if (current.kills > beforeKill.kills) {
      killed = true;
      break;
    }
    const live = current.enemies.find(enemy => enemy.id === targetId) ?? current.enemies.find(enemy => enemy.revealed);
    if (live) {
      aim = await aimPoint(live.x, live.y);
      if (aim.onScreen) await page.mouse.move(aim.x, aim.y);
    }
    await page.waitForTimeout(60);
  }
  await page.mouse.up();
  const afterKill = await snapshot();
  assert(killed && afterKill.kills > beforeKill.kills, `target should be destroyed (kills ${beforeKill.kills} → ${afterKill.kills})`);
  assert(afterKill.score > beforeKill.score, `score should increase (${beforeKill.score} → ${afterKill.score})`);
  const hudScore = Number(await page.locator('#hud-score').innerText());
  assert(hudScore === afterKill.score, `HUD score ${hudScore} must equal simulation score ${afterKill.score}`);
  const comboText = await page.locator('#hud-combo').innerText();
  assert(comboText.startsWith('×'), `combo HUD should show multiplier, got "${comboText}"`);
  pass('aim + kill + score', `kills ${beforeKill.kills}→${afterKill.kills}, score ${beforeKill.score}→${afterKill.score}, HUD=${hudScore}, combo=${comboText}`);

  // ---- 5. Pause via Escape: overlay, freeze, resume ----------------------
  await page.keyboard.press('Escape');
  await page.waitForTimeout(120);
  const paused = await snapshot();
  assert(paused.phase === 'playing', 'phase stays playing while paused');
  assert(paused.overlays.pause === false, 'pause overlay must be visible');
  assert(paused.reasons.includes('manual'), `pause reasons: ${paused.reasons.join(',')}`);
  const pauseTitle = await page.locator('#pause-title').innerText();
  assert(pauseTitle.length > 0, 'pause title should be rendered');
  await shot('05-pause.png');
  await page.waitForTimeout(450);
  const stillPaused = await snapshot();
  assert(stillPaused.x === paused.x && stillPaused.y === paused.y, 'player must not move while paused');
  assert(stillPaused.shots === paused.shots && stillPaused.score === paused.score, 'shots/score must freeze while paused');
  pass('pause freezes simulation', `reasons=[${stillPaused.reasons.join(',')}] overlay visible, pos ${paused.x},${paused.y} stable`);

  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  const resumed = await snapshot();
  assert(resumed.overlays.pause === true, 'pause overlay should hide after resume');
  assert(!resumed.reasons.includes('manual'), 'manual pause reason should be cleared');
  pass('Escape resumes', `reasons=[${resumed.reasons.join(',')}]`);

  // ---- 6. Kit settings dialog: theme (incl. colorblind), language ---------
  await page.click('[data-kit-settings]');
  await page.waitForTimeout(200);
  const dialogOpen = await snapshot();
  assert(dialogOpen.dialogOpen === true, 'kit settings dialog should open');
  assert(dialogOpen.reasons.includes('settings'), `settings should pause lifecycle, reasons=[${dialogOpen.reasons.join(',')}]`);
  assert(dialogOpen.overlays.pause === true, 'manual pause overlay must not appear for settings pause');
  const dialogVisible = await page.locator('dialog.ag-dialog[open]').isVisible();
  assert(dialogVisible, 'settings dialog should be open in the top layer');
  pass('kit settings dialog opens', `lifecycle reasons=[${dialogOpen.reasons.join(',')}]`);

  await page.locator('dialog.ag-dialog[open] select[data-setting="theme"]').selectOption('dark');
  await page.waitForTimeout(250);
  const dark = await snapshot();
  assert(dark.themeSetting === 'dark' && dark.theme === 'dark', `dark theme should apply (setting=${dark.themeSetting}, data=${dark.theme})`);
  const htmlDark = await page.evaluate(() => document.documentElement.classList.contains('dark'));
  assert(htmlDark, 'kit should toggle html.dark for dark theme');
  await shot('06-settings-dark.png');
  pass('theme dark via kit', `setting=${dark.themeSetting}, data-ag-theme=${dark.theme}, html.dark=${htmlDark}`);

  await page.locator('dialog.ag-dialog[open] select[data-setting="language"]').selectOption('en');
  await page.waitForTimeout(200);
  const englishLabel = await page.locator('.sp-stat-label').first().innerText();
  assert(englishLabel === 'Score', `language switch should change HUD label to "Score", got "${englishLabel}"`);
  const englishDialog = await page.locator('dialog.ag-dialog[open]').innerText();
  assert(/Settings/i.test(englishDialog), 'kit dialog should switch to English');
  pass('language switch via kit', `HUD label "${englishLabel}", dialog localised`);

  // Kit dialog offers colorblind; consumer settings store now accepts and persists it.
  await page.locator('dialog.ag-dialog[open] select[data-setting="theme"]').selectOption('colorblind');
  await page.waitForTimeout(220);
  const afterColorblind = await snapshot();
  const dialogStatusText = await page.locator('dialog.ag-dialog[open] .ag-status[role="status"]').last().innerText();
  const colorblindProbe = await page.evaluate(() => ({
    htmlDark: document.documentElement.classList.contains('dark'),
    rootBg: getComputedStyle(document.documentElement).backgroundColor,
    canvasGround: getComputedStyle(document.getElementById('game')).getPropertyValue('--sp-ground').trim(),
    stored: JSON.parse(localStorage.getItem('ag-games:scoper-panzer:settings:v1') ?? 'null'),
    selected: document.querySelector('dialog.ag-dialog[open] select[data-setting="theme"]')?.value,
  }));
  assert(afterColorblind.themeSetting === 'colorblind', `colorblind should apply (got ${afterColorblind.themeSetting})`);
  assert(afterColorblind.theme === 'colorblind', `data-ag-theme should be colorblind (got ${afterColorblind.theme})`);
  assert(colorblindProbe.selected === 'colorblind', `select should stay on colorblind (got ${colorblindProbe.selected})`);
  assert(colorblindProbe.htmlDark === false, 'colorblind is a light palette, html.dark must be false');
  assert(colorblindProbe.rootBg === 'rgb(238, 243, 248)', `root background should use colorblind palette, got ${colorblindProbe.rootBg}`);
  assert(colorblindProbe.canvasGround === '#eef3f8', `canvas palette should use colorblind ground, got ${colorblindProbe.canvasGround}`);
  assert(colorblindProbe.stored?.data?.theme === 'colorblind', 'colorblind must persist in settings key');
  assert(/Preferences saved|Preferenze salvate/i.test(dialogStatusText), `dialog should report saved, got "${dialogStatusText.trim()}"`);
  await shot('06b-settings-colorblind.png');
  pass('theme colorblind via kit', `setting=${afterColorblind.themeSetting}, data-ag-theme=${afterColorblind.theme}, ground=${colorblindProbe.canvasGround}, status="${dialogStatusText.trim()}"`);

  await page.locator('dialog.ag-dialog[open] select[data-setting="theme"]').selectOption('dark');
  await page.locator('dialog.ag-dialog[open] select[data-setting="language"]').selectOption('it');
  await page.waitForTimeout(200);
  const restored = await snapshot();
  assert(restored.themeSetting === 'dark' && restored.theme === 'dark' && restored.language === 'it', 'theme/language restored');
  const settingsRaw = await page.evaluate(() => localStorage.getItem('ag-games:scoper-panzer:settings:v1'));
  assert(settingsRaw && JSON.parse(settingsRaw).data.theme === 'dark', 'settings persisted in versioned kit key');
  pass('settings persisted', `ag-games:scoper-panzer:settings:v1 theme=dark`);

  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  const afterDialog = await snapshot();
  assert(afterDialog.dialogOpen === false, 'Escape should close the kit dialog');
  assert(!afterDialog.reasons.includes('settings'), `settings reason cleared, reasons=[${afterDialog.reasons.join(',')}]`);
  pass('settings close resumes game', `reasons=[${afterDialog.reasons.join(',')}], theme=${afterDialog.theme}`);

  // ---- 7. Game over #1: save progress, retry -----------------------------
  const preOver = await snapshot();
  const over = await dieAndWait('game over #1');
  assert(over.hp === 0, 'hp should be 0 at game over');
  const overScore = Number(await page.locator('#over-score').innerText());
  assert(overScore === over.score, `overlay score ${overScore} must equal simulation score ${over.score}`);
  const overBest = Number(await page.locator('#over-best').innerText());
  assert(overBest === over.progress.bestScore && overBest >= preOver.score, `overlay best ${overBest} vs progress ${over.progress.bestScore}`);
  assert(over.progress.runs >= 1, 'run counter should increment');
  const progressRaw = await page.evaluate(() => localStorage.getItem('ag-games:scoper-panzer:progress:v1'));
  assert(progressRaw, 'progress must be saved under versioned key');
  const progressSaved = JSON.parse(progressRaw);
  assert(progressSaved.version === 1 && progressSaved.data.bestScore === over.progress.bestScore, 'saved envelope matches snapshot');
  assert(over.saveStatus === 'persistent', `save status should be persistent, got ${over.saveStatus}`);
  const newRecordVisible = await page.locator('#over-new-record').isVisible();
  assert(newRecordVisible === (over.score > 0), 'new record badge should reflect whether a record was set');
  await shot('07-gameover.png');
  pass('game over + versioned save', `score=${over.score}, best=${overBest}, runs=${over.progress.runs}, status=${over.saveStatus}, newRecord=${newRecordVisible}`);

  await page.click('#btn-retry');
  const retry = await waitFor(snapshot => snapshot.phase === 'playing' && snapshot.score === 0, 3000, 'retry run');
  assert(retry.hp === retry.maxHp && retry.wave === 1, 'retry must reset hp and wave');
  assert(retry.overlays.over === true, 'game over overlay hidden after retry');
  assert(retry.progress.bestScore === over.progress.bestScore, 'best score persists across runs');
  await page.waitForTimeout(200);
  const retryLater = await snapshot();
  assert(retryLater.remaining > 0, 'new run should be spawning enemies');
  pass('retry starts fresh run', `hp ${retry.hp}/${retry.maxHp}, wave ${retry.wave}, best kept ${retry.progress.bestScore}`);

  // ---- 8. Game over #2 → back to menu → keyboard start -------------------
  await dieAndWait('game over #2');
  await page.click('#btn-menu');
  await page.waitForTimeout(200);
  const menu = await snapshot();
  assert(menu.phase === 'menu', 'back to menu should set phase menu');
  assert(menu.overlays.start === false && menu.overlays.over === true, 'start overlay visible, game over overlay hidden');
  const focusedStart = await page.evaluate(() => document.activeElement?.id);
  assert(focusedStart === 'btn-start', `focus should return to start button, got ${focusedStart}`);
  await page.keyboard.press('Enter');
  let keyboardRun = await waitFor(snapshot => snapshot.phase === 'playing', 2000, 'Enter on start button');
  assert(keyboardRun.score === 0 && keyboardRun.hp === keyboardRun.maxHp, 'keyboard-started run is fresh');
  pass('menu → keyboard start', 'focus returned to #btn-start, Enter starts a fresh run');

  // ---- 9. Pause overlay buttons: restart, settings from pause ------------
  await page.keyboard.press('KeyP');
  await page.waitForTimeout(150);
  keyboardRun = await snapshot();
  assert(keyboardRun.overlays.pause === false && keyboardRun.reasons.includes('manual'), 'P should pause and show pause overlay');
  await page.click('#btn-restart');
  await page.waitForTimeout(220);
  const restarted = await snapshot();
  assert(restarted.phase === 'playing' && restarted.score === 0 && restarted.overlays.pause === true, 'restart from pause resumes fresh run');
  assert(!restarted.reasons.includes('manual'), 'manual reason cleared after restart');
  pass('restart from pause overlay', `score=${restarted.score}, hp=${restarted.hp}/${restarted.maxHp}`);

  await page.click('#btn-pause');
  await page.waitForTimeout(150);
  await page.click('#btn-pause-settings');
  await page.waitForTimeout(200);
  const pauseSettings = await snapshot();
  assert(pauseSettings.dialogOpen && pauseSettings.reasons.includes('settings'), 'settings from pause should open dialog');
  await shot('08-pause-settings.png');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  const afterPauseSettings = await snapshot();
  assert(!afterPauseSettings.dialogOpen, 'dialog closed with Escape');
  assert(afterPauseSettings.overlays.pause === false && afterPauseSettings.reasons.includes('manual'), 'returns to manual pause overlay');
  pass('settings opened from pause overlay', `reasons=[${afterPauseSettings.reasons.join(',')}]`);

  await page.click('#btn-resume');
  await page.waitForTimeout(180);
  const resumedFromButton = await snapshot();
  assert(resumedFromButton.overlays.pause === true && resumedFromButton.reasons.length === 0, 'resume button clears pause');
  pass('resume button', `reasons=[${resumedFromButton.reasons.join(',')}]`);

  // ---- 10. Fullscreen: header + guide leave the layout, battlefield grows --
  const preFullscreen = await page.evaluate(() => ({
    scrollHeight: document.documentElement.scrollHeight,
    innerHeight: window.innerHeight,
  }));
  assert(preFullscreen.scrollHeight > preFullscreen.innerHeight, 'page should scroll before fullscreen');
  await page.click('[data-kit-fullscreen]');
  await page.waitForFunction(() => document.body.classList.contains('fullscreen-mode'), undefined, { timeout: 3000 });
  await page.waitForTimeout(300);
  const fullscreen = await page.evaluate(() => {
    const visible = selector => {
      const node = document.querySelector(selector);
      if (!node) return false;
      const rect = node.getBoundingClientRect();
      return getComputedStyle(node).display !== 'none' && rect.width > 0 && rect.height > 0;
    };
    const canvas = document.getElementById('game').getBoundingClientRect();
    const stage = document.querySelector('.stage').getBoundingClientRect();
    const hud = document.querySelector('.sp-hud').getBoundingClientRect();
    const topbar = document.querySelector('.sp-topbar').getBoundingClientRect();
    return {
      bodyClass: document.body.classList.contains('fullscreen-mode'),
      native: document.fullscreenElement !== null,
      brand: visible('.sp-brand'),
      guide: visible('.sp-guide'),
      hud: visible('.sp-hud'),
      kitControls: visible('#kit-controls [data-kit-fullscreen]'),
      stage: { top: Math.round(stage.top), bottom: Math.round(stage.bottom), width: Math.round(stage.width), height: Math.round(stage.height) },
      hudTop: Math.round(hud.top),
      hudBottom: Math.round(hud.bottom),
      topbarBottom: Math.round(topbar.bottom),
      canvas: { width: Math.round(canvas.width), height: Math.round(canvas.height), bottom: Math.round(canvas.bottom) },
      scrollHeight: document.documentElement.scrollHeight,
      innerHeight: window.innerHeight,
      docWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    };
  });
  assert(fullscreen.bodyClass, 'fullscreen-mode must be on body');
  assert(!fullscreen.brand, 'header brand must be hidden in fullscreen');
  assert(!fullscreen.guide, '"Come si gioca" guide must be hidden in fullscreen');
  assert(fullscreen.hud, 'HUD must stay visible in fullscreen');
  assert(fullscreen.kitControls, 'kit controls (exit fullscreen) must stay reachable');
  assert(fullscreen.topbarBottom <= fullscreen.hudTop + 1, `controls must not overlap the HUD (${fullscreen.topbarBottom} > ${fullscreen.hudTop})`);
  assert(fullscreen.stage.height > 400, `stage should take most of the viewport height, got ${fullscreen.stage.height}`);
  assert(fullscreen.stage.top >= fullscreen.hudBottom - 1, 'stage should start below the HUD');
  assert(fullscreen.canvas.bottom <= fullscreen.innerHeight + 1, `canvas must fit the viewport (${fullscreen.canvas.bottom} > ${fullscreen.innerHeight})`);
  assert(fullscreen.scrollHeight <= fullscreen.innerHeight + 1, `no page scroll in fullscreen (${fullscreen.scrollHeight} > ${fullscreen.innerHeight})`);
  assert(fullscreen.docWidth <= fullscreen.clientWidth + 1, 'no horizontal overflow in fullscreen');
  await shot('12-fullscreen.png');
  pass('fullscreen layout', `native=${fullscreen.native}, stage ${fullscreen.stage.width}×${fullscreen.stage.height}, canvas ${fullscreen.canvas.width}×${fullscreen.canvas.height}, brand hidden, controls reachable`);

  await page.click('[data-kit-fullscreen]');
  await page.waitForFunction(() => !document.body.classList.contains('fullscreen-mode'), undefined, { timeout: 3000 });
  await page.waitForTimeout(250);
  const exited = await page.evaluate(() => ({
    bodyClass: document.body.classList.contains('fullscreen-mode'),
    helpVisible: document.getElementById('btn-help').getBoundingClientRect().height > 0,
    brandVisible: document.querySelector('.sp-brand').getBoundingClientRect().height > 0,
  }));
  assert(!exited.bodyClass, 'fullscreen-mode must be removed after exit');
  assert(exited.helpVisible && exited.brandVisible, 'header controls and brand must come back after exit');
  pass('fullscreen exit restores chrome', 'header and help button visible again');

  // ---- 11. Fatal console/page errors & network hygiene -------------------
  assert(report.pageErrors.length === 0, `page errors: ${report.pageErrors.join(' | ')}`);
  assert(report.consoleErrors.length === 0, `console errors: ${report.consoleErrors.join(' | ')}`);
  assert(report.badResponses.length === 0, `HTTP errors: ${report.badResponses.join(' | ')}`);
  assert(report.externalRequests.length === 0, `external requests: ${report.externalRequests.join(' | ')}`);
  pass('no page errors / failed requests / external requests', `requests all same-origin (${origin})`);
  await context.close();
  context = undefined;

  // ---- 12. Mobile touch context: layout and tap-to-start ------------------
  context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: 'it-IT',
    colorScheme: 'dark',
  });
  page = await context.newPage();
  const mobileErrors = [];
  const mobileConsoleErrors = [];
  page.on('pageerror', error => mobileErrors.push(String(error)));
  page.on('console', message => {
    if (message.type() === 'error') mobileConsoleErrors.push(message.text());
  });
  await page.goto(server.url, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__scoperReady === true, undefined, { timeout: 15000 });
  const mobileStart = await snapshot();
  assert(mobileStart.phase === 'menu' && mobileStart.theme === 'dark', `mobile should boot in menu with system dark theme, got ${mobileStart.phase}/${mobileStart.theme}`);
  const mobileMetrics = await measureLayout(page, 2, 'mobile-touch');
  checkLayout(mobileMetrics, 2, '390×844 touch');
  assert(mobileMetrics.canvas.height >= 320 && mobileMetrics.canvas.height <= 480, `mobile canvas height ${mobileMetrics.canvas.height}`);
  await shot('09-mobile-start.png');

  const iosProbe = await page.evaluate(async () => {
    const canvas = getComputedStyle(document.getElementById('game'));
    const meta = name => document.querySelector(`meta[name="${name}"]`)?.getAttribute('content') ?? null;
    const touchIconHref = document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute('href') ?? null;
    const manifestHref = document.querySelector('link[rel="manifest"]')?.getAttribute('href') ?? null;
    let manifest = null;
    const iconStatuses = [];
    if (manifestHref) {
      const response = await fetch(manifestHref);
      if (response.ok) manifest = await response.json();
      for (const icon of manifest?.icons ?? []) {
        iconStatuses.push({ src: icon.src, status: (await fetch(icon.src)).status });
      }
    }
    const touchIconStatus = touchIconHref ? (await fetch(touchIconHref)).status : null;
    return {
      viewport: meta('viewport') ?? '',
      capable: meta('apple-mobile-web-app-capable'),
      statusBar: meta('apple-mobile-web-app-status-bar-style'),
      touchIcon: touchIconHref,
      touchIconStatus,
      manifestHref,
      manifest,
      iconStatuses,
      rotateHint: getComputedStyle(document.querySelector('.sp-rotate-hint')).display !== 'none',
      touchAction: canvas.touchAction,
      userSelect: canvas.userSelect,
      overscroll: getComputedStyle(document.body).overscrollBehavior,
      tapHighlight: getComputedStyle(document.querySelector('.ag-game')).webkitTapHighlightColor,
    };
  });
  assert(iosProbe.viewport.includes('viewport-fit=cover'), `viewport must cover safe areas, got "${iosProbe.viewport}"`);
  assert(iosProbe.capable === 'yes', 'apple-mobile-web-app-capable meta missing');
  assert(iosProbe.statusBar === 'black-translucent', 'iOS status bar meta missing');
  assert(iosProbe.touchIcon === './apple-touch-icon.png' && iosProbe.touchIconStatus === 200, `apple-touch-icon missing or not served (${iosProbe.touchIcon} → ${iosProbe.touchIconStatus})`);
  assert(iosProbe.manifestHref === './manifest.webmanifest', `manifest link missing (${iosProbe.manifestHref})`);
  assert(iosProbe.manifest?.display === 'standalone', `manifest display should be standalone, got ${iosProbe.manifest?.display}`);
  assert(iosProbe.manifest?.orientation === 'landscape', `manifest orientation should be landscape, got ${iosProbe.manifest?.orientation}`);
  assert((iosProbe.manifest?.icons?.length ?? 0) >= 2 && iosProbe.iconStatuses.every(icon => icon.status === 200), `manifest icons must be served: ${JSON.stringify(iosProbe.iconStatuses)}`);
  assert(iosProbe.rotateHint, 'portrait touch should show the rotate hint');
  assert(iosProbe.touchAction === 'none', `canvas touch-action should be none, got ${iosProbe.touchAction}`);
  assert(iosProbe.userSelect === 'none', `canvas user-select should be none, got ${iosProbe.userSelect}`);
  assert(iosProbe.overscroll === 'none', `body overscroll-behavior should be none, got ${iosProbe.overscroll}`);
  pass('iOS hardening', `viewport-fit=cover, Apple meta, touch icon 200, PWA manifest standalone/landscape (${iosProbe.iconStatuses.length} icone 200), rotate hint, canvas touch-action=none user-select=none, overscroll=none, tap-highlight=${iosProbe.tapHighlight}`);

  await page.tap('#btn-start');
  await page.waitForTimeout(250);
  const mobilePlay = await snapshot();
  assert(mobilePlay.phase === 'playing' && mobilePlay.overlays.start === true, 'tap on start should begin a run on touch');
  const pauseButtonBox = await page.locator('#btn-pause').boundingBox();
  assert(pauseButtonBox && pauseButtonBox.height >= 44, `touch pause button should be at least 44px tall (got ${pauseButtonBox?.height})`);
  await shot('10-mobile-playing.png');

  // Touch drag on the canvas: left half moves, right half aims and fires.
  const box = await page.locator('#game').boundingBox();
  const client = await context.newCDPSession(page);
  const leftStart = { x: box.x + box.width * 0.2, y: box.y + box.height * 0.68 };
  const leftEnd = { x: leftStart.x + 44, y: leftStart.y };
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: leftStart.x, y: leftStart.y, id: 1 }] });
  for (let i = 1; i <= 5; i += 1) {
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: leftStart.x + ((leftEnd.x - leftStart.x) * i) / 5, y: leftStart.y, id: 1 }],
    });
    await page.waitForTimeout(40);
  }
  await page.waitForTimeout(420);
  const afterTouchMove = await snapshot();
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  assert(afterTouchMove.x - mobilePlay.x > 40, `left touch drag should move right: ${mobilePlay.x} → ${afterTouchMove.x}`);
  const rightStart = { x: box.x + box.width * 0.78, y: box.y + box.height * 0.6 };
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: rightStart.x, y: rightStart.y, id: 2 }] });
  for (let i = 1; i <= 4; i += 1) {
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: rightStart.x + i * 6, y: rightStart.y - i * 12, id: 2 }],
    });
    await page.waitForTimeout(50);
  }
  await page.waitForTimeout(250);
  const afterTouchAim = await snapshot();
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  assert(afterTouchAim.shots > afterTouchMove.shots, `right touch drag should aim and fire: shots ${afterTouchMove.shots} → ${afterTouchAim.shots}`);
  await shot('11-mobile-touch.png');
  pass('touch controls (CDP touch events)', `left stick moved +${(afterTouchMove.x - mobilePlay.x).toFixed(0)}px, right stick shots ${afterTouchMove.shots}→${afterTouchAim.shots}`);

  // ---- 13. Landscape phone: battlefield fills the viewport ---------------
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(250);
  const landscape = await page.evaluate(() => {
    const rect = selector => {
      const r = document.querySelector(selector).getBoundingClientRect();
      return { top: Math.round(r.top), bottom: Math.round(r.bottom), width: Math.round(r.width), height: Math.round(r.height) };
    };
    const columns = selector => getComputedStyle(document.querySelector(selector)).gridTemplateColumns.split(' ').filter(Boolean).length;
    const visible = selector => {
      const node = document.querySelector(selector);
      return node ? getComputedStyle(node).display !== 'none' && node.getBoundingClientRect().height > 0 : false;
    };
    return {
      viewport: { width: window.innerWidth, height: window.innerHeight },
      hudColumns: columns('.sp-hud-grid'),
      hudRows: [...new Set([...document.querySelectorAll('.sp-hud-grid > .sp-stat')].map(node => Math.round(node.getBoundingClientRect().top)))].length,
      helpOpen: document.getElementById('help-dialog')?.open ?? false,
      footer: visible('.sp-footer'),
      rotateHint: visible('.sp-rotate-hint'),
      stage: rect('.stage'),
      canvas: rect('#game'),
      pauseButton: rect('#btn-pause'),
      docWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      scrollHeight: document.documentElement.scrollHeight,
      innerHeight: window.innerHeight,
    };
  });
  assert(landscape.hudColumns === 6 && landscape.hudRows === 1, `landscape HUD should be 6 columns on 1 row, got ${landscape.hudColumns} col / ${landscape.hudRows} rows`);
  assert(!landscape.helpOpen && !landscape.footer, 'landscape phone keeps the help dialog closed and hides the footer');
  assert(!landscape.rotateHint, 'landscape hides the rotate hint');
  assert(landscape.stage.height >= 220, `landscape stage should be at least 220px tall, got ${landscape.stage.height}`);
  assert(landscape.canvas.bottom <= landscape.innerHeight + 1, `landscape canvas must fit without scrolling (${landscape.canvas.bottom} > ${landscape.innerHeight})`);
  assert(landscape.scrollHeight <= landscape.innerHeight + 1, `landscape must not scroll (${landscape.scrollHeight} > ${landscape.innerHeight})`);
  assert(landscape.docWidth <= landscape.clientWidth + 1, 'landscape must not overflow horizontally');
  assert(landscape.pauseButton.height >= 36, `landscape pause button should stay tappable (${landscape.pauseButton.height}px)`);
  await shot('13-landscape.png');
  pass('landscape phone layout', `844×390 → HUD ${landscape.hudColumns}×${landscape.hudRows}, stage ${landscape.stage.width}×${landscape.stage.height}, canvas bottom ${landscape.canvas.bottom}/${landscape.innerHeight}, no scroll`);

  // ---- 14. Fullscreen fallback (iPhone has no Fullscreen API) ------------
  await page.evaluate(() => {
    Element.prototype.requestFullscreen = () => Promise.reject(new Error('Fullscreen API unavailable (iOS simulation)'));
  });
  await page.click('[data-kit-fullscreen]');
  await page.waitForFunction(() => document.body.classList.contains('fullscreen-mode'), undefined, { timeout: 3000 });
  await page.waitForTimeout(200);
  const fallback = await page.evaluate(() => {
    const visible = selector => {
      const node = document.querySelector(selector);
      return node ? getComputedStyle(node).display !== 'none' && node.getBoundingClientRect().height > 0 : false;
    };
    return {
      nativeElement: document.fullscreenElement,
      bodyClass: document.body.classList.contains('fullscreen-mode'),
      appClass: document.getElementById('app').classList.contains('ag-fullscreen'),
      helpButton: visible('#btn-help'),
      brand: visible('.sp-brand'),
      hud: visible('.sp-hud'),
      controls: visible('#kit-controls [data-kit-fullscreen]'),
      scrollHeight: document.documentElement.scrollHeight,
      innerHeight: window.innerHeight,
    };
  });
  assert(fallback.bodyClass && fallback.appClass && fallback.nativeElement === null, 'fallback fullscreen should be CSS-driven without a native fullscreen element');
  assert(!fallback.brand, 'fallback fullscreen hides the brand');
  assert(fallback.helpButton, 'fallback fullscreen keeps the help button reachable');
  assert(fallback.hud && fallback.controls, 'fallback fullscreen keeps the HUD and the exit controls');
  assert(fallback.scrollHeight <= fallback.innerHeight + 1, 'fallback fullscreen must not scroll');
  await shot('14-fullscreen-fallback.png');
  pass('fullscreen fallback (iOS simulation)', 'requestFullscreen rejected → ag-fullscreen class, guide hidden, HUD + exit controls visible, no scroll');
  await page.click('[data-kit-fullscreen]');
  await page.waitForFunction(() => !document.body.classList.contains('fullscreen-mode'), undefined, { timeout: 3000 });
  pass('fullscreen fallback exit', 'body class removed, chrome restored');

  assert(mobileErrors.length === 0, `mobile page errors: ${mobileErrors.join(' | ')}`);
  assert(mobileConsoleErrors.length === 0, `mobile console errors: ${mobileConsoleErrors.join(' | ')}`);

  await context.close();
  context = undefined;

  report.finishedAt = new Date().toISOString();
  report.ok = true;
  await writeFile(join(artifacts, 'report.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  console.log(`\nBROWSER TEST PASSED: ${results.length} checks, ${report.screenshots.length} screenshots in ${artifacts}`);
} catch (error) {
  failed = true;
  report.ok = false;
  report.error = error instanceof Error ? `${error.message}\n${error.stack ?? ''}` : String(error);
  report.finishedAt = new Date().toISOString();
  console.error(`\nBROWSER TEST FAILED: ${error instanceof Error ? error.message : String(error)}`);
  if (page) {
    try {
      await page.screenshot({ path: join(artifacts, 'failure.png') });
      report.screenshots.push(join(artifacts, 'failure.png'));
      report.failureState = await page.evaluate(() => (window.__scoperDebug ? window.__scoperDebug.snapshot() : null));
    } catch (captureError) {
      console.error('Could not capture failure state:', captureError);
    }
  }
  await writeFile(join(artifacts, 'report.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8').catch(() => {});
} finally {
  if (context) await context.close().catch(() => {});
  await browser.close().catch(() => {});
  await server.close();
}
if (failed) process.exitCode = 1;
