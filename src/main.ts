// Scope Panzer — browser entry point. Simulation is pure (sim.ts); this file wires DOM, kit and input.
import { I18n, InputManager, FixedStepLoop, type SettingsStore } from '../vendor/videogames-kit/src/index.js';
import { GameUIController } from '../vendor/videogames-kit/src/integration.js';
import {
  createGame,
  drainEvents,
  enemiesRemaining,
  isDifficulty,
  revealEnemy,
  spawnEnemy,
  stepGame,
  SIM_HZ,
  VIEW_W,
  WORLD_W,
  WORLD_H,
  type Difficulty,
  type EnemyKind,
  type GameState,
  type InputState,
  type SimEvent,
} from './sim.js';
import { Renderer, type StickOverlay } from './renderer.js';
import { BoardController } from './board-ui.js';
import { STRINGS, difficultyLabelKey, type Language } from './strings.js';
import { environmentForWave } from './environment.js';
import { createProgressStore, mergeProgress, type Progress, type SaveStatus } from './save.js';
import { GAME_ID, registerScoperProfile } from './profile.js';
import { createScoperSettings } from './settings.js';

declare global {
  interface Window {
    __scoperReady?: boolean;
    __scoperDebug?: {
      snapshot: () => Record<string, unknown>;
      spawn: (kind: EnemyKind, dx: number, dy: number, reveal?: boolean) => boolean;
      setWave: (wave: number) => void;
      bench: (frames?: number) => { frames: number; totalMs: number; avgMs: number; textureMs: number };
      board: {
        open: (seed?: number) => void;
        exit: () => void;
        fastForward: () => void;
        snapshot: () => Record<string, unknown> | null;
      };
    };
  }
}

type Phase = 'menu' | 'playing' | 'over';

const PREVIEW_SEED = 7;

interface TouchPointer {
  id: number;
  role: 'left' | 'right';
  originX: number;
  originY: number;
  lastX: number;
  lastY: number;
}

function must<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Elemento mancante: #${id}`);
  return element as T;
}

function saveNoteKey(status: SaveStatus): string {
  if (status === 'persistent') return 'startSavePersistent';
  if (status === 'memory') return 'startSaveMemory';
  if (status === 'future') return 'startSaveFuture';
  if (status === 'invalid') return 'startSaveInvalid';
  return 'startSaveEmpty';
}

function boot(): void {
  registerScoperProfile();
  const settings = createScoperSettings(GAME_ID);

  const app = must<HTMLDivElement>('app');
  const kitControls = must<HTMLDivElement>('kit-controls');
  const canvas = must<HTMLCanvasElement>('game');
  const hudScore = must<HTMLElement>('hud-score');
  const hudBest = must<HTMLElement>('hud-best');
  const hudWave = must<HTMLElement>('hud-wave');
  const hudEnemies = must<HTMLElement>('hud-enemies');
  const hudCombo = must<HTMLElement>('hud-combo');
  const hudVite = must<HTMLElement>('hud-vite');
  const startOverlay = must<HTMLElement>('overlay-start');
  const btnStart = must<HTMLButtonElement>('btn-start');
  const startDifficulty = must<HTMLElement>('start-difficulty');
  const startBest = must<HTMLElement>('start-best');
  const startSave = must<HTMLElement>('start-save');
  const bootError = must<HTMLElement>('boot-error');
  const pauseOverlay = must<HTMLElement>('overlay-pause');
  const overOverlay = must<HTMLElement>('overlay-over');
  const overScore = must<HTMLElement>('over-score');
  const overWave = must<HTMLElement>('over-wave');
  const overKills = must<HTMLElement>('over-kills');
  const overBest = must<HTMLElement>('over-best');
  const overNewRecord = must<HTMLElement>('over-new-record');
  const btnResume = must<HTMLButtonElement>('btn-resume');
  const btnRestart = must<HTMLButtonElement>('btn-restart');
  const btnPauseSettings = must<HTMLButtonElement>('btn-pause-settings');
  const btnRetry = must<HTMLButtonElement>('btn-retry');
  const btnMenu = must<HTMLButtonElement>('btn-menu');
  const banner = must<HTMLElement>('banner');
  const btnPause = must<HTMLButtonElement>('btn-pause');
  const btnPulse = must<HTMLButtonElement>('btn-pulse');
  const sonarStatus = must<HTMLElement>('sonar-status');
  const btnHelp = must<HTMLButtonElement>('btn-help');
  const helpDialog = must<HTMLDialogElement>('help-dialog');
  const btnStartBoard = must<HTMLButtonElement>('btn-start-board');
  const btnStartHotseat = must<HTMLButtonElement>('btn-start-hotseat');
  const hudPanel = must<HTMLElement>('hud-panel');
  const stagePanel = must<HTMLElement>('stage-panel');
  const boardPanel = must<HTMLElement>('board-panel');
  const boardGrid = must<HTMLElement>('board-grid');
  const boardSquads = must<HTMLElement>('board-squads');
  const boardActions = must<HTMLElement>('board-actions');
  const boardLog = must<HTMLElement>('board-log');
  const boardRound = must<HTMLElement>('board-round');
  const boardTurn = must<HTMLElement>('board-turn');
  const boardResult = must<HTMLElement>('board-result');
  const boardResultTitle = must<HTMLElement>('board-result-title');
  const boardResultReason = must<HTMLElement>('board-result-reason');
  const boardAgain = must<HTMLButtonElement>('board-again');
  const boardResultMenu = must<HTMLButtonElement>('board-result-menu');
  const boardMenu = must<HTMLButtonElement>('board-menu');
  const boardStatus = must<HTMLElement>('board-status');
  const boardRulesBtn = must<HTMLButtonElement>('board-rules-btn');
  const boardRulesDialog = must<HTMLDialogElement>('board-rules');
  const boardHandoff = must<HTMLElement>('board-handoff');
  const boardHandoffTitle = must<HTMLElement>('board-handoff-title');
  const boardHandoffBtn = must<HTMLButtonElement>('board-handoff-btn');

  const initialLanguage: Language = settings.getSnapshot().language === 'en' ? 'en' : 'it';
  const i18n = new I18n(STRINGS, { language: initialLanguage, fallback: 'it' });

  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const prefersReducedMotion = (): boolean => {
    const motion = settings.getSnapshot().motion;
    return motion === 'reduced' || (motion === 'system' && reducedMotionQuery.matches);
  };

  const renderer = new Renderer(canvas, { reducedMotion: prefersReducedMotion });

  const progress = createProgressStore({
    onError: (error, operation) => console.warn(`Scope Panzer progressi (${operation}):`, error),
  });
  let progressData: Progress = progress.load();
  let saveStatus: SaveStatus = progress.status;

  let phase: Phase = 'menu';
  let runCounter = 0;
  let kit: GameUIController | null = null;
  let board: BoardController | null = null;

  const previewDifficulty = (): Difficulty => {
    const value = settings.getSnapshot().difficulty;
    return isDifficulty(value) ? value : 'standard';
  };
  let state: GameState = createGame({ difficulty: previewDifficulty(), seed: PREVIEW_SEED });
  renderer.snapCamera(state);

  const textCache = new Map<HTMLElement, string>();
  const attrCache = new Map<string, string>();
  function writeText(element: HTMLElement, text: string): void {
    if (textCache.get(element) === text) return;
    textCache.set(element, text);
    element.textContent = text;
  }
  function writeAttr(element: HTMLElement, name: string, value: string): void {
    const key = `${name}:${element.id}`;
    if (attrCache.get(key) === value) return;
    attrCache.set(key, value);
    element.setAttribute(name, value);
  }

  function updateStartOverlay(): void {
    const difficulty = previewDifficulty();
    writeText(startDifficulty, i18n.t('startDifficulty', { name: i18n.t(difficultyLabelKey(difficulty)) }));
    writeText(
      startBest,
      progressData.bestScore > 0
        ? i18n.t('startBest', { score: progressData.bestScore, wave: Math.max(1, progressData.bestWave) })
        : i18n.t('startBestNone'),
    );
    writeText(startSave, i18n.t(saveNoteKey(saveStatus)));
    writeText(hudBest, String(progressData.bestScore));
  }

  function updateHud(force = false): void {
    if (force) textCache.clear();
    writeText(hudScore, String(state.score));
    writeText(hudBest, String(progressData.bestScore));
    writeText(hudWave, String(Math.max(1, state.wave)));
    writeText(hudEnemies, String(enemiesRemaining(state)));
    writeText(hudCombo, `×${Math.min(5, Math.max(1, state.combo))}`);
    const hp = Math.max(0, state.player.hp);
    const max = state.player.maxHp;
    writeText(hudVite, '♥'.repeat(hp) + '♡'.repeat(Math.max(0, max - hp)));
    writeAttr(hudVite, 'aria-label', i18n.t('viteAria', { n: hp, max }));
  }

  function syncSonarUi(force = false): void {
    if (force) textCache.clear();
    const paused = kit?.lifecycle.paused ?? false;
    const cooldown = state.player.pulseCooldown;
    const pulseDisabled = phase !== 'playing' || paused || cooldown > 0;
    if (btnPulse.disabled !== pulseDisabled) btnPulse.disabled = pulseDisabled;
    writeText(
      sonarStatus,
      cooldown > 0 ? i18n.t('sonarWait', { s: cooldown.toFixed(1) }) : i18n.t('sonarReady'),
    );
    const pauseDisabled = phase !== 'playing';
    if (btnPause.disabled !== pauseDisabled) btnPause.disabled = pauseDisabled;
    writeAttr(btnPause, 'aria-pressed', String(phase === 'playing' && paused));
    writeAttr(btnPause, 'aria-label', i18n.t(paused && phase === 'playing' ? 'resume' : 'pause'));
  }

  function syncOverlays(): void {
    const manualPause = kit?.lifecycle.reasons.includes('manual') ?? false;
    startOverlay.hidden = phase !== 'menu';
    pauseOverlay.hidden = !(phase === 'playing' && manualPause);
    overOverlay.hidden = phase !== 'over';
  }

  let bannerTimer: number | undefined;
  function showBanner(text: string, ms = 2200): void {
    writeText(banner, text);
    banner.hidden = false;
    if (bannerTimer !== undefined) window.clearTimeout(bannerTimer);
    bannerTimer = window.setTimeout(() => {
      banner.hidden = true;
      bannerTimer = undefined;
    }, ms);
  }
  function hideBanner(): void {
    if (bannerTimer !== undefined) {
      window.clearTimeout(bannerTimer);
      bannerTimer = undefined;
    }
    banner.hidden = true;
  }

  function applyLanguage(language: string): void {
    const lang: Language = language === 'en' ? 'en' : 'it';
    i18n.setLanguage(lang);
    document.title = i18n.t('documentTitle');
    for (const element of document.querySelectorAll<HTMLElement>('[data-i18n]')) {
      const key = element.dataset.i18n;
      if (key) element.textContent = i18n.t(key);
    }
    for (const element of document.querySelectorAll<HTMLElement>('[data-i18n-aria]')) {
      const key = element.dataset.i18nAria;
      if (key) element.setAttribute('aria-label', i18n.t(key));
    }
    updateStartOverlay();
    updateHud(true);
    syncSonarUi(true);
    board?.refresh();
  }

  // ---- Input state -------------------------------------------------------
  const input = new InputManager({
    keys: {
      ArrowLeft: 'left',
      KeyA: 'left',
      ArrowRight: 'right',
      KeyD: 'right',
      ArrowUp: 'up',
      KeyW: 'up',
      ArrowDown: 'down',
      KeyS: 'down',
    },
    gamepad: {},
  });
  input.setEnabled(false);

  const actionKeys = new Set<string>();
  const touchPointers = new Map<number, TouchPointer>();
  let mouseAim: { x: number; y: number } | null = null;
  let mouseFire = false;
  let pulseQueued = false;
  let lastStickAim: number | null = null;
  let padPulseHeld = false;
  let padPauseHeld = false;

  function queuePulse(): void {
    if (phase !== 'playing' || kit?.lifecycle.paused) return;
    pulseQueued = true;
  }

  function clearTransientInput(): void {
    actionKeys.clear();
    touchPointers.clear();
    mouseFire = false;
    pulseQueued = false;
    padPulseHeld = false;
    padPauseHeld = false;
    renderer.setTouch({ left: null, right: null });
    input.clear();
  }

  function togglePause(): void {
    if (phase !== 'playing' || !kit) return;
    if (kit.lifecycle.reasons.includes('manual')) kit.lifecycle.resume('manual');
    else kit.lifecycle.pause('manual');
  }

  const FIRE_KEYS = new Set(['Space']);
  const PULSE_KEYS = new Set(['KeyE', 'KeyQ']);
  const PAUSE_KEYS = new Set(['Escape', 'KeyP']);

  window.addEventListener('keydown', event => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (kit?.dialog.element.open || helpDialog.open || boardRulesDialog.open) return;
    const target = event.target instanceof Element ? event.target : null;
    const interactive = Boolean(target?.closest('input,textarea,select,button,a,[contenteditable]:not([contenteditable="false"])'));
    const manualPause = phase === 'playing' && (kit?.lifecycle.reasons.includes('manual') ?? false);
    if (PAUSE_KEYS.has(event.code)) {
      if (interactive && !manualPause) return;
      if (event.repeat) {
        event.preventDefault();
        return;
      }
      togglePause();
      if (phase === 'playing' || (kit?.lifecycle.reasons.includes('manual') ?? false)) event.preventDefault();
      return;
    }
    if (interactive) return;
    if (FIRE_KEYS.has(event.code)) {
      if (phase === 'playing' && !kit?.lifecycle.paused) {
        actionKeys.add(event.code);
        event.preventDefault();
      }
      return;
    }
    if (PULSE_KEYS.has(event.code)) {
      if (!event.repeat && phase === 'playing' && !kit?.lifecycle.paused) {
        queuePulse();
        event.preventDefault();
      }
    }
  });
  window.addEventListener('keyup', event => {
    actionKeys.delete(event.code);
  });
  window.addEventListener('blur', () => {
    clearTransientInput();
  });

  function updateMouseAim(event: PointerEvent): void {
    const view = renderer.clientToView(event.clientX, event.clientY);
    mouseAim = renderer.viewToWorld(view.x, view.y);
    lastStickAim = null;
  }

  function updateTouchOverlay(): void {
    let left: StickOverlay | null = null;
    let right: StickOverlay | null = null;
    for (const pointer of touchPointers.values()) {
      const stick: StickOverlay = {
        x: pointer.originX,
        y: pointer.originY,
        dx: pointer.lastX - pointer.originX,
        dy: pointer.lastY - pointer.originY,
      };
      if (pointer.role === 'left') left = stick;
      else right = stick;
    }
    renderer.setTouch({ left, right });
  }

  canvas.addEventListener('pointerdown', event => {
    if (phase !== 'playing' || kit?.lifecycle.paused) return;
    canvas.focus({ preventScroll: true });
    if (event.pointerType === 'mouse') {
      updateMouseAim(event);
      if (event.button === 0) {
        mouseFire = true;
        canvas.setPointerCapture?.(event.pointerId);
      } else if (event.button === 2) {
        event.preventDefault();
        queuePulse();
      }
      return;
    }
    event.preventDefault();
    const view = renderer.clientToView(event.clientX, event.clientY);
    const role: 'left' | 'right' = view.x < VIEW_W / 2 ? 'left' : 'right';
    for (const pointer of touchPointers.values()) if (pointer.role === role) return;
    const point = renderer.clientToCanvas(event.clientX, event.clientY);
    touchPointers.set(event.pointerId, {
      id: event.pointerId,
      role,
      originX: point.x,
      originY: point.y,
      lastX: point.x,
      lastY: point.y,
    });
    canvas.setPointerCapture?.(event.pointerId);
    updateTouchOverlay();
  });

  canvas.addEventListener('pointermove', event => {
    if (event.pointerType === 'mouse') {
      updateMouseAim(event);
      return;
    }
    const pointer = touchPointers.get(event.pointerId);
    if (!pointer) return;
    event.preventDefault();
    const point = renderer.clientToCanvas(event.clientX, event.clientY);
    pointer.lastX = point.x;
    pointer.lastY = point.y;
    updateTouchOverlay();
  });

  function releasePointer(event: PointerEvent): void {
    if (event.pointerType === 'mouse') {
      if (event.button === 0 || event.type === 'pointercancel') mouseFire = false;
      return;
    }
    if (touchPointers.delete(event.pointerId)) updateTouchOverlay();
  }
  canvas.addEventListener('pointerup', releasePointer);
  canvas.addEventListener('pointercancel', releasePointer);
  canvas.addEventListener('pointerleave', event => {
    if (event.pointerType === 'mouse' && event.buttons === 0) mouseFire = false;
  });
  canvas.addEventListener('contextmenu', event => event.preventDefault());

  function readInput(): InputState {
    const keys = input.poll();
    let moveX = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    let moveY = (keys.down ? 1 : 0) - (keys.up ? 1 : 0);
    let aimX = Number.NaN;
    let aimY = Number.NaN;
    let firing = actionKeys.has('Space') || mouseFire;
    let pulse = pulseQueued;
    pulseQueued = false;

    for (const pointer of touchPointers.values()) {
      const dx = pointer.lastX - pointer.originX;
      const dy = pointer.lastY - pointer.originY;
      if (pointer.role === 'left') {
        const maxRadius = 48;
        const length = Math.hypot(dx, dy);
        if (length > 7) {
          const limit = Math.min(1, maxRadius / length);
          moveX += (dx * limit) / maxRadius;
          moveY += (dy * limit) / maxRadius;
        }
      } else {
        firing = true;
        const length = Math.hypot(dx, dy);
        if (length > 14) {
          aimX = state.player.x + (dx / length) * 300;
          aimY = state.player.y + (dy / length) * 300;
        }
      }
    }

    const pads = navigator.getGamepads?.() ?? [];
    const pad = Array.from(pads).find(candidate => candidate?.connected);
    if (pad) {
      const deadzone = (value: number): number => (Math.abs(value) < 0.22 ? 0 : value);
      const lx = deadzone(pad.axes[0] ?? 0);
      const ly = deadzone(pad.axes[1] ?? 0);
      if (lx !== 0 || ly !== 0) {
        moveX += lx;
        moveY += ly;
      }
      if (pad.buttons[12]?.pressed) moveY -= 1;
      if (pad.buttons[13]?.pressed) moveY += 1;
      if (pad.buttons[14]?.pressed) moveX -= 1;
      if (pad.buttons[15]?.pressed) moveX += 1;
      const rx = pad.axes[2] ?? 0;
      const ry = pad.axes[3] ?? 0;
      const rmag = Math.hypot(rx, ry);
      if (rmag > 0.35) {
        lastStickAim = Math.atan2(ry, rx);
        aimX = state.player.x + Math.cos(lastStickAim) * 300;
        aimY = state.player.y + Math.sin(lastStickAim) * 300;
      }
      if (pad.buttons[7]?.pressed || pad.buttons[5]?.pressed) firing = true;
      const pulseHeld = Boolean(pad.buttons[1]?.pressed);
      if (pulseHeld && !padPulseHeld) pulse = true;
      padPulseHeld = pulseHeld;
      const pauseHeld = Boolean(pad.buttons[9]?.pressed);
      if (pauseHeld && !padPauseHeld) togglePause();
      padPauseHeld = pauseHeld;
    } else {
      padPulseHeld = false;
      padPauseHeld = false;
    }

    if (!Number.isFinite(aimX) || !Number.isFinite(aimY)) {
      if (mouseAim) {
        aimX = mouseAim.x;
        aimY = mouseAim.y;
      } else if (lastStickAim !== null) {
        aimX = state.player.x + Math.cos(lastStickAim) * 300;
        aimY = state.player.y + Math.sin(lastStickAim) * 300;
      } else {
        aimX = state.player.x + Math.cos(state.player.bodyAngle) * 260;
        aimY = state.player.y + Math.sin(state.player.bodyAngle) * 260;
      }
    }

    return { moveX, moveY, aimX, aimY, firing, pulse };
  }

  // ---- Audio -------------------------------------------------------------
  function playSound(event: SimEvent): void {
    const audio = kit?.audio;
    if (!audio) return;
    switch (event.type) {
      case 'shot':
        audio.tone({ frequencies: [620, 320], spacing: 0.018, duration: 0.05, volume: 0.035, wave: 'square' });
        break;
      case 'enemyShot':
        audio.tone({ frequencies: [180, 130], spacing: 0.03, duration: 0.07, volume: 0.022, wave: 'triangle' });
        break;
      case 'hit':
        audio.tone({ frequencies: [420, 360], spacing: 0.02, duration: 0.05, volume: 0.03, wave: 'square' });
        break;
      case 'spark':
        audio.tone({ frequencies: [240], duration: 0.03, volume: 0.012, wave: 'triangle' });
        break;
      case 'kill':
        audio.tone({ frequencies: [180, 120, 70], spacing: 0.045, duration: 0.14, volume: 0.055, wave: 'sawtooth' });
        break;
      case 'hurt':
        audio.tone({ frequencies: [130, 90, 60], spacing: 0.05, duration: 0.18, volume: 0.07, wave: 'sawtooth' });
        break;
      case 'pickup':
        audio.tone({ frequencies: [660, 880, 1100], spacing: 0.06, duration: 0.12, volume: 0.045, wave: 'sine' });
        break;
      case 'pulse':
        audio.tone({ frequencies: [180, 300, 440], spacing: 0.055, duration: 0.26, volume: 0.045, wave: 'sine' });
        break;
      case 'reveal':
        audio.tone({ frequencies: [920, 1180], spacing: 0.03, duration: 0.07, volume: 0.018, wave: 'sine' });
        break;
      case 'wave':
        audio.tone({ frequencies: [392, 523], spacing: 0.1, duration: 0.16, volume: 0.04, wave: 'triangle' });
        break;
      case 'waveClear':
        audio.tone({ frequencies: [523, 659, 784], spacing: 0.09, duration: 0.16, volume: 0.045, wave: 'sine' });
        break;
      case 'gameover':
        audio.tone({ frequencies: [220, 165, 110], spacing: 0.16, duration: 0.32, volume: 0.06, wave: 'sawtooth' });
        break;
      default:
        break;
    }
  }

  function handleSimEvent(event: SimEvent): void {
    if (event.type === 'gameover') {
      // Draw the final explosion before the run is closed.
      renderer.handleEvent(event);
      playSound(event);
      finishRun();
      return;
    }
    renderer.handleEvent(event);
    playSound(event);
    if (event.type === 'wave') {
      showBanner(i18n.t('waveBanner', { n: event.value ?? state.wave }));
    } else if (event.type === 'waveClear') {
      showBanner(i18n.t('waveClearBanner', { bonus: event.value ?? 0 }));
    } else if (event.type === 'pickup') {
      const key = event.kind === 'heal' ? 'pickupHeal' : event.kind === 'flare' ? 'pickupFlare' : 'pickupRapid';
      showBanner(i18n.t(key), 1700);
    }
  }

  // ---- Run control -------------------------------------------------------
  function finishRun(): void {
    if (phase !== 'playing') return;
    phase = 'over';
    loop.stop();
    input.setEnabled(false);
    clearTransientInput();
    hideBanner();
    const { next, newRecord } = mergeProgress(progressData, {
      score: state.score,
      wave: state.wave,
      kills: state.kills,
    });
    progressData = next;
    if (saveStatus !== 'future') {
      try {
        progress.save(next);
        saveStatus = progress.status;
      } catch (error) {
        saveStatus = progress.status === 'future' ? 'future' : 'memory';
        console.warn('Scope Panzer: salvataggio progressi non riuscito:', error);
      }
    }
    writeText(overScore, String(state.score));
    writeText(overWave, String(Math.max(1, state.wave)));
    writeText(overKills, String(state.kills));
    writeText(overBest, String(progressData.bestScore));
    overNewRecord.hidden = !newRecord;
    updateStartOverlay();
    updateHud(true);
    syncSonarUi(true);
    syncOverlays();
    renderer.render(state);
    btnRetry.focus({ preventScroll: true });
  }

  function beginRun(): void {
    if (!kit) return;
    void kit.audio.unlock();
    hideBanner();
    runCounter += 1;
    const seed = (Date.now() + runCounter * 2654435761) >>> 0;
    state = createGame({ difficulty: previewDifficulty(), seed });
    phase = 'playing';
    mouseAim = null;
    lastStickAim = null;
    clearTransientInput();
    renderer.resetEffects();
    renderer.snapCamera(state);
    if (kit.lifecycle.reasons.includes('manual')) kit.lifecycle.resume('manual');
    updateHud(true);
    updateStartOverlay();
    syncSonarUi(true);
    syncOverlays();
    renderer.render(state);
    if (!kit.lifecycle.paused) {
      input.setEnabled(true);
      loop.start();
    }
    canvas.focus({ preventScroll: true });
  }

  function backToMenu(): void {
    if (!kit) return;
    phase = 'menu';
    loop.stop();
    input.setEnabled(false);
    clearTransientInput();
    hideBanner();
    if (kit.lifecycle.reasons.includes('manual')) kit.lifecycle.resume('manual');
    state = createGame({ difficulty: previewDifficulty(), seed: PREVIEW_SEED });
    renderer.resetEffects();
    renderer.snapCamera(state);
    updateHud(true);
    syncSonarUi(true);
    syncOverlays();
    renderer.render(state);
    btnStart.focus({ preventScroll: true });
  }

  function enterBoardMode(seed?: number, hotseat = false): void {
    if (!board) return;
    hideBanner();
    loop.stop();
    input.setEnabled(false);
    clearTransientInput();
    if (kit?.lifecycle.reasons.includes('manual')) kit.lifecycle.resume('manual');
    hudPanel.hidden = true;
    stagePanel.hidden = true;
    boardPanel.hidden = false;
    board.open(seed, { hotseat });
    boardMenu.focus({ preventScroll: true });
  }

  function exitBoardMode(): void {
    board?.close();
    boardPanel.hidden = true;
    hudPanel.hidden = false;
    stagePanel.hidden = false;
    backToMenu();
  }

  // ---- Loop --------------------------------------------------------------
  const loop = new FixedStepLoop({
    hz: SIM_HZ,
    maxSteps: 8,
    update(dt) {
      if (phase !== 'playing' || state.status !== 'playing') return;
      const frameInput = readInput();
      stepGame(state, frameInput, dt);
      renderer.advance(dt);
      for (const event of drainEvents(state)) handleSimEvent(event);
      if (phase !== 'playing') return;
      updateHud();
      syncSonarUi();
    },
    render() {
      renderer.render(state);
    },
  });

  // ---- Kit controller (settings, sound, fullscreen, lifecycle) -----------
  const unsubscribeSettings = settings.subscribe(() => {
    const snapshot = settings.getSnapshot();
    applyLanguage(snapshot.language);
    renderer.refreshTheme();
    if (phase === 'menu') {
      state = createGame({ difficulty: previewDifficulty(), seed: PREVIEW_SEED });
      renderer.snapCamera(state);
    }
    renderer.render(state);
  });
  void unsubscribeSettings;

  try {
    kit = new GameUIController({
      gameId: GAME_ID,
      // Kit 0.3.0 types the theme as system/light/dark while its UI and CSS
      // already expose colorblind; our store persists the wider value.
      settings: settings as unknown as SettingsStore,
      root: app,
      mount: kitControls,
      onOpen: () => {
        loop.stop();
        input.setEnabled(false);
        clearTransientInput();
        hideBanner();
        syncOverlays();
        syncSonarUi(true);
      },
      onClose: () => {
        clearTransientInput();
        syncOverlays();
        if (phase === 'playing' && !kit?.lifecycle.paused) {
          input.setEnabled(true);
          loop.start();
        }
        syncSonarUi(true);
      },
    });
  } catch (error) {
    throw new Error('Integrazione videogames-kit non riuscita', { cause: error });
  }

  board = new BoardController({
    panel: boardPanel,
    grid: boardGrid,
    squads: boardSquads,
    actions: boardActions,
    log: boardLog,
    status: boardStatus,
    round: boardRound,
    turn: boardTurn,
    result: boardResult,
    resultTitle: boardResultTitle,
    resultReason: boardResultReason,
    again: boardAgain,
    resultMenu: boardResultMenu,
    menu: boardMenu,
    rulesButton: boardRulesBtn,
    rulesDialog: boardRulesDialog,
    handoff: boardHandoff,
    handoffTitle: boardHandoffTitle,
    handoffButton: boardHandoffBtn,
    i18n,
    onExit: () => exitBoardMode(),
    onSound: sound => {
      const audio = kit?.audio;
      if (!audio) return;
      switch (sound) {
        case 'select':
          audio.tone({ frequencies: [520], duration: 0.04, volume: 0.02, wave: 'square' });
          break;
        case 'move':
          audio.tone({ frequencies: [160, 120], spacing: 0.04, duration: 0.09, volume: 0.03, wave: 'triangle' });
          break;
        case 'fire':
          audio.tone({ frequencies: [620, 320], spacing: 0.018, duration: 0.05, volume: 0.035, wave: 'square' });
          break;
        case 'hit':
          audio.tone({ frequencies: [180, 120, 70], spacing: 0.045, duration: 0.14, volume: 0.055, wave: 'sawtooth' });
          break;
        case 'miss':
          audio.tone({ frequencies: [240], duration: 0.03, volume: 0.012, wave: 'triangle' });
          break;
        case 'win':
          audio.tone({ frequencies: [523, 659, 784], spacing: 0.09, duration: 0.16, volume: 0.045, wave: 'sine' });
          break;
        case 'lose':
          audio.tone({ frequencies: [220, 165, 110], spacing: 0.16, duration: 0.32, volume: 0.06, wave: 'sawtooth' });
          break;
      }
    },
  });

  // iOS suspends the Web Audio context on background tabs, calls or lock. Re-unlock
  // on every gesture so sound recovers without reloading the page.
  const resumeAudio = (): void => {
    if (kit) void kit.audio.unlock();
  };
  document.addEventListener('pointerdown', resumeAudio, { passive: true });
  document.addEventListener('keydown', resumeAudio);

  renderer.refreshTheme();

  const appearanceObserver = new MutationObserver(() => {
    renderer.refreshTheme();
    renderer.render(state);
  });
  appearanceObserver.observe(app, {
    attributes: true,
    attributeFilter: ['data-ag-theme', 'data-ag-contrast', 'data-ag-motion'],
  });

  const resizeObserver = new ResizeObserver(() => {
    if (renderer.resize()) renderer.render(state);
  });
  resizeObserver.observe(canvas);

  reducedMotionQuery.addEventListener('change', () => renderer.render(state));

  // ---- Buttons -----------------------------------------------------------
  btnStart.addEventListener('click', () => beginRun());
  btnStartBoard.addEventListener('click', () => enterBoardMode());
  btnStartHotseat.addEventListener('click', () => enterBoardMode(undefined, true));
  btnRetry.addEventListener('click', () => beginRun());
  btnRestart.addEventListener('click', () => beginRun());
  btnResume.addEventListener('click', () => {
    togglePause();
    canvas.focus({ preventScroll: true });
  });
  btnMenu.addEventListener('click', () => backToMenu());
  btnPause.addEventListener('click', () => {
    togglePause();
    if (!kit?.lifecycle.reasons.includes('manual')) canvas.focus({ preventScroll: true });
  });
  btnPulse.addEventListener('click', () => {
    queuePulse();
    canvas.focus({ preventScroll: true });
  });
  btnPauseSettings.addEventListener('click', () => {
    kit?.open(btnPauseSettings);
  });
  btnHelp.addEventListener('click', () => {
    if (helpDialog.open) {
      helpDialog.close();
      return;
    }
    helpDialog.showModal();
    kit?.lifecycle.pause('help');
    loop.stop();
    input.setEnabled(false);
    clearTransientInput();
  });
  helpDialog.addEventListener('close', () => {
    if (kit?.lifecycle.reasons.includes('help')) kit.lifecycle.resume('help');
    if (phase === 'playing' && kit && !kit.lifecycle.paused) {
      input.setEnabled(true);
      loop.start();
    }
    btnHelp.focus({ preventScroll: true });
  });

  const musicTimer = window.setInterval(() => {
    if (!kit || phase !== 'playing' || kit.lifecycle.paused || state.status !== 'playing') return;
    kit.audio.tone({ frequencies: [58, 87], spacing: 0.18, duration: 0.7, volume: 0.018, channel: 'music', wave: 'triangle' });
  }, 1050);
  void musicTimer;

  // ---- First paint and readiness -----------------------------------------
  applyLanguage(settings.getSnapshot().language);
  updateStartOverlay();
  syncOverlays();
  updateHud(true);
  syncSonarUi(true);
  renderer.render(state);

  btnStart.dataset.i18n = 'start';
  btnStart.textContent = i18n.t('start');
  btnStart.disabled = false;
  bootError.hidden = true;
  window.__scoperReady = true;

  if (location.hostname === '127.0.0.1' || location.hostname === 'localhost' || location.hostname === '::1') {
    window.__scoperDebug = {
      snapshot: () => ({
        phase,
        reasons: kit?.lifecycle.reasons.slice() ?? [],
        status: state.status,
        difficulty: state.difficulty,
        wave: state.wave,
        environment: environmentForWave(state.wave).id,
        tracks: renderer.trackCount,
        wavePhase: state.wavePhase,
        score: state.score,
        kills: state.kills,
        shots: state.shots,
        hp: state.player.hp,
        maxHp: state.player.maxHp,
        x: Math.round(state.player.x * 10) / 10,
        y: Math.round(state.player.y * 10) / 10,
        remaining: enemiesRemaining(state),
        revealed: state.enemies.filter(enemy => enemy.revealed).length,
        bullets: state.bullets.length,
        pulseCooldown: Math.round(state.player.pulseCooldown * 100) / 100,
        saveStatus,
        progress: { ...progressData },
        camera: renderer.cameraPosition(),
        enemies: state.enemies.map(enemy => ({
          id: enemy.id,
          kind: enemy.kind,
          x: Math.round(enemy.x * 10) / 10,
          y: Math.round(enemy.y * 10) / 10,
          hp: enemy.hp,
          revealed: enemy.revealed,
        })),
        overlays: { start: startOverlay.hidden, pause: pauseOverlay.hidden, over: overOverlay.hidden },
        dialogOpen: kit?.dialog.element.open ?? false,
        theme: app.dataset.agTheme ?? null,
        themeSetting: settings.getSnapshot().theme,
        language: settings.getSnapshot().language,
      }),
      spawn: (kind: EnemyKind, dx: number, dy: number, reveal = true) => {
        if (phase !== 'playing' || state.status !== 'playing') return false;
        if (kind !== 'scout' && kind !== 'panzer' && kind !== 'corazzato') return false;
        const x = Math.max(30, Math.min(WORLD_W - 30, state.player.x + dx));
        const y = Math.max(30, Math.min(WORLD_H - 30, state.player.y + dy));
        const enemy = spawnEnemy(state, kind, x, y);
        enemy.fireCooldown = 0.6;
        if (reveal) revealEnemy(state, enemy, 30);
        return true;
      },
      setWave: (wave: number) => {
        state.wave = Math.max(1, Math.min(99, Math.floor(wave)));
        updateHud(true);
        renderer.render(state);
      },
      bench: (frames = 120) => {
        const started = performance.now();
        for (let i = 0; i < frames; i += 1) renderer.render(state);
        const ms = performance.now() - started;
        return {
          frames,
          totalMs: Math.round(ms * 10) / 10,
          avgMs: Math.round((ms / frames) * 100) / 100,
          textureMs: Math.round(renderer.textureMs * 10) / 10,
        };
      },
      board: {
        open: (seed?: number) => enterBoardMode(seed),
        exit: () => exitBoardMode(),
        fastForward: () => board?.fastForward(),
        snapshot: () => board?.snapshot() ?? null,
      },
    };
  }
}

try {
  boot();
} catch (error) {
  console.error('Scope Panzer: avvio non riuscito', error);
  const errorElement = document.getElementById('boot-error');
  const message =
    errorElement?.textContent?.trim() || 'Avvio non riuscito. Ricarica la pagina o usa un browser recente con canvas 2D.';
  if (errorElement) {
    errorElement.textContent = message;
    errorElement.hidden = false;
  }
  const startOverlay = document.getElementById('overlay-start');
  if (startOverlay) startOverlay.hidden = false;
  const startButton = document.getElementById('btn-start');
  if (startButton instanceof HTMLButtonElement) {
    startButton.disabled = true;
    startButton.textContent = message;
  }
}
