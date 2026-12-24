// DOM controller for the Scope Panzer card variant. The rules live in board.ts;
// this file only renders them and turns clicks into engine calls.
import type { I18n } from '../vendor/videogames-kit/src/index.js';
import {
  SCENARIOS,
  UNIT_ROSTER,
  UNIT_SPECS,
  applyMove,
  availableActions,
  autoSquad,
  canFireAt,
  cellAt,
  createBoard,
  declineFire,
  declineMove,
  deploySquad,
  deploymentRow,
  drawTerrain,
  exploreQuadrant,
  fireAt,
  firingHand,
  hitChance,
  isPassable,
  lightSearch,
  lightTargets,
  otherArmy,
  passTurn,
  placeTerrain,
  quadrantAt,
  quadrantCells,
  quadrantsContaining,
  rosterCount,
  searchCell,
  setSquad,
  skipLight,
  squadPoints,
  setAmbush,
  startMove,
  type Army,
  type BoardLogEntry,
  type BoardState,
  type BoardUnit,
  type FiringHand,
  type ScenarioId,
  type TerrainKind,
  type UnitId,
  type UnitSpec,
} from './board.js';
import { placeAiTerrain, runAiTurn } from './board-ai.js';

export type BoardSound = 'select' | 'move' | 'fire' | 'hit' | 'miss' | 'win' | 'lose';

export interface BoardControllerOptions {
  panel: HTMLElement;
  grid: HTMLElement;
  squads: HTMLElement;
  actions: HTMLElement;
  log: HTMLElement;
  status: HTMLElement;
  round: HTMLElement;
  turn: HTMLElement;
  result: HTMLElement;
  resultTitle: HTMLElement;
  resultReason: HTMLElement;
  again: HTMLButtonElement;
  resultMenu: HTMLButtonElement;
  menu: HTMLButtonElement;
  rulesButton: HTMLButtonElement;
  rulesDialog: HTMLDialogElement;
  handoff: HTMLElement;
  handoffTitle: HTMLElement;
  handoffButton: HTMLButtonElement;
  i18n: I18n;
  onExit: () => void;
  onSound?: (sound: BoardSound) => void;
}

type Armed = 'move' | 'explore' | 'search' | null;
type UiMode = 'squad' | 'terrain' | 'deploy' | 'playing';

const PLAYER: Army = 'us';
const ENEMY: Army = 'de';

function terrainLabelKey(kind: TerrainKind): string {
  if (kind === 'meadow') return 'terrainMeadow';
  if (kind === 'hill') return 'terrainHill';
  if (kind === 'lake') return 'terrainLake';
  return 'terrainMountain';
}

function artId(spec: UnitSpec): string {
  if (spec.kind === 'infantry') return spec.id === 'atgun' || spec.id === 'pak40' ? 'sp-art-gun' : 'sp-art-infantry';
  if (spec.special === 'stug') return 'sp-art-assault';
  if (spec.special === 'openTurret') return 'sp-art-td';
  if (spec.kind === 'heavy') return 'sp-art-heavy';
  if (spec.kind === 'light') return 'sp-art-light';
  return 'sp-art-medium';
}

function arrowGlyph(fromRow: number, fromCol: number, toRow: number, toCol: number): string {
  const dr = Math.sign(toRow - fromRow);
  const dc = Math.sign(toCol - fromCol);
  if (dr === 0) return dc >= 0 ? '→' : '←';
  if (dc === 0) return dr > 0 ? '↓' : '↑';
  if (dr > 0) return dc > 0 ? '↘' : '↙';
  return dc > 0 ? '↗' : '↖';
}

function scenarioKey(id: ScenarioId): string {
  if (id === 'battle') return 'scenarioBattle';
  if (id === 'greatBattle') return 'scenarioGreatBattle';
  return 'scenarioSkirmish';
}

export class BoardController {
  private readonly options: BoardControllerOptions;
  private state: BoardState | null = null;
  private selection: UnitId[] = [];
  private mode: UiMode = 'squad';
  private armed: Armed = null;
  private deployment: number[] = [];
  private moveAssignment: number[] = [];
  private swap: number | null = null;
  private attackerIndex: number | null = null;
  private terrainChoice = 0;
  private aiTimer: number | undefined;
  private openFlag = false;
  private resultAnnounced = false;
  private aiTrace: number[] = [];
  private focusIndex = 0;
  private hotseat = false;
  private setupArmy: Army = 'us';

  constructor(options: BoardControllerOptions) {
    this.options = options;
    options.grid.addEventListener('click', event => {
      const element = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-index]') : null;
      if (!element) return;
      const index = Number(element.dataset.index);
      if (Number.isInteger(index)) this.onCellClick(index);
    });
    options.grid.addEventListener('keydown', event => {
      const moves: Record<string, [number, number]> = {
        ArrowUp: [-1, 0],
        ArrowDown: [1, 0],
        ArrowLeft: [0, -1],
        ArrowRight: [0, 1],
      };
      const delta = moves[event.key];
      const state = this.state;
      if (!delta || !state) return;
      event.preventDefault();
      const cell = cellAt(state, this.focusIndex);
      const row = Math.min(state.rows - 1, Math.max(0, cell.row + delta[0]));
      const col = Math.min(state.cols - 1, Math.max(0, cell.col + delta[1]));
      this.focusIndex = row * state.cols + col;
      this.render();
      this.options.grid.querySelector<HTMLElement>(`[data-index="${this.focusIndex}"]`)?.focus();
    });
    options.menu.addEventListener('click', () => this.options.onExit());
    options.resultMenu.addEventListener('click', () => this.options.onExit());
    options.again.addEventListener('click', () => this.open(undefined, { hotseat: this.hotseat }));
    options.rulesButton.addEventListener('click', () => options.rulesDialog.showModal());
    options.handoffButton.addEventListener('click', () => this.acceptHandoff());
  }

  isOpen(): boolean {
    return this.openFlag;
  }

  open(seed = Date.now() >>> 0, options: { hotseat?: boolean } = {}): void {
    this.clearAiTimer();
    this.hotseat = options.hotseat ?? false;
    this.setupArmy = 'us';
    this.state = createBoard({ seed });
    this.selection = [];
    this.mode = 'squad';
    this.armed = null;
    this.deployment = [];
    this.moveAssignment = [];
    this.swap = null;
    this.attackerIndex = null;
    this.terrainChoice = 0;
    this.focusIndex = 0;
    this.openFlag = true;
    this.resultAnnounced = false;
    this.aiTrace = [];
    this.options.panel.hidden = false;
    this.options.handoff.hidden = true;
    this.options.result.hidden = true;
    this.render();
  }

  close(): void {
    this.openFlag = false;
    this.clearAiTimer();
  }

  refresh(): void {
    if (this.openFlag) this.render();
  }

  private get i18n(): I18n {
    return this.options.i18n;
  }

  private t(key: string, params?: Record<string, string | number>): string {
    return this.i18n.t(key, params);
  }

  private sound(kind: BoardSound): void {
    this.options.onSound?.(kind);
  }

  private clearAiTimer(): void {
    if (this.aiTimer !== undefined) {
      window.clearTimeout(this.aiTimer);
      this.aiTimer = undefined;
    }
  }

  private scheduleAi(): void {
    this.clearAiTimer();
    const state = this.state;
    if (!state || !this.openFlag) return;
    if (this.hotseat) return;
    if (state.phase !== 'playing' || state.turn !== ENEMY) return;
    if (state.pending && !(state.pending.kind === 'light' && state.pending.army === ENEMY)) return;
    this.aiTimer = window.setTimeout(() => {
      this.aiTimer = undefined;
      const current = this.state;
      if (!current || !this.openFlag) return;
      try {
        runAiTurn(current);
      } catch (error) {
        console.error('Scope Panzer: mossa AI non riuscita', error);
        if (current.pending) current.pending = null;
        if (current.phase === 'playing' && current.turn === ENEMY) passTurn(current);
      }
      this.aiTrace = this.traceLastAction();
      this.render();
      this.scheduleAi();
    }, 750);
  }

  private armyName(army: Army): string {
    return this.t(army === 'us' ? 'armyUs' : 'armyDe');
  }

  private cellCode(row: number, col: number): string {
    return `${String.fromCharCode(65 + col)}${row + 1}`;
  }

  /** "B2-C3" label for a 2x2 quadrant. */
  private anchorCode(quadrant: number): string {
    const state = this.state;
    if (!state) return '';
    const topLeft = quadrantCells(state, quadrant)[0];
    if (topLeft === undefined) return '';
    const cell = cellAt(state, topLeft);
    const bottomRight = this.cellCode(Math.min(cell.row + 1, state.rows - 1), Math.min(cell.col + 1, state.cols - 1));
    return `${this.cellCode(cell.row, cell.col)}-${bottomRight}`;
  }

  // ---- Rendering ---------------------------------------------------------

  private render(): void {
    const state = this.state;
    if (!state) return;
    this.options.round.textContent = this.t('boardRound', { n: state.round });
    this.options.turn.textContent = this.t(state.turn === 'us' ? 'boardTurnUs' : 'boardTurnDe');
    this.renderGrid();
    this.renderSquads();
    this.renderActions();
    this.renderLog();
    this.renderStatus();
    this.renderResult();
  }

  private renderStatus(): void {
    const state = this.state;
    if (!state) return;
    const last = state.log.at(-1);
    this.options.status.textContent = last ? this.logText(last) : '';
    this.options.status.dataset.tone = state.phase === 'over' ? 'over' : state.turn === 'us' ? 'us' : 'de';
  }

  private deploymentPreview(): Map<number, BoardUnit> | null {
    const state = this.state;
    if (!state || this.mode !== 'deploy') return null;
    const preview = new Map<number, BoardUnit>();
    this.deployment.forEach((cellIndex, i) => {
      const unit = state.squads[this.setupArmy][i];
      if (unit) preview.set(cellIndex, unit);
    });
    return preview;
  }

  private movePreview(): Map<number, BoardUnit | null> | null {
    const state = this.state;
    const pending = state?.pending;
    if (!state || !pending || pending.kind !== 'move') return null;
    const indices = quadrantCells(state, pending.quadrant);
    const preview = new Map<number, BoardUnit | null>();
    indices.forEach((cellIndex, slot) => {
      const source = this.moveAssignment[slot];
      preview.set(cellIndex, source === undefined ? cellAt(state, cellIndex).unit : cellAt(state, source).unit);
    });
    return preview;
  }

  private attackersFor(targetIndex: number): number[] {
    const state = this.state;
    if (!state) return [];
    const pending = state.pending;
    if (pending?.kind === 'fire' && pending.requiredAttacker !== undefined) {
      return canFireAt(state, pending.requiredAttacker, targetIndex) ? [pending.requiredAttacker] : [];
    }
    const attackers: number[] = [];
    for (const cell of state.cells) {
      if (cell.unit?.army !== this.viewArmy()) continue;
      if (canFireAt(state, cell.index, targetIndex)) attackers.push(cell.index);
    }
    return attackers;
  }

  private activeCells(): Set<number> {
    const active = new Set<number>();
    const state = this.state;
    if (!state) return active;
    if (this.mode === 'deploy') {
      const row = state.rows - 1;
      for (let col = 0; col < state.cols; col += 1) active.add(row * state.cols + col);
      return active;
    }
    if (this.mode === 'terrain') {
      if (state.terrainHands[this.setupArmy].length === 0) return active;
      for (const cell of state.cells) {
        if (cell.row === 0 || cell.row === state.rows - 1) continue;
        if (cell.terrain || cell.unit) continue;
        active.add(cell.index);
      }
      return active;
    }
    if (state.phase !== 'playing' || state.turn !== this.viewArmy()) return active;
    const pending = state.pending;
    if (pending?.kind === 'light') {
      active.add(pending.lightIndex);
      for (const index of lightTargets(state, pending.lightIndex)) active.add(index);
    } else if (pending?.kind === 'move') {
      for (const index of quadrantCells(state, pending.quadrant)) active.add(index);
    } else if (pending?.kind === 'fire') {
      active.add(pending.targetIndex);
      for (const index of this.attackersFor(pending.targetIndex)) active.add(index);
    } else if (this.armed === 'move') {
      for (const q of availableActions(state, this.viewArmy()).moveQuadrants) for (const index of quadrantCells(state, q)) active.add(index);
    } else if (this.armed === 'explore') {
      for (const q of availableActions(state, this.viewArmy()).exploreQuadrants) for (const index of quadrantCells(state, q)) active.add(index);
    } else if (this.armed === 'search') {
      for (const index of availableActions(state, this.viewArmy()).searchTargets) active.add(index);
    }
    return active;
  }

  private renderGrid(): void {
    const state = this.state;
    if (!state) return;
    if (this.focusIndex >= state.cells.length) this.focusIndex = 0;
    const active = this.activeCells();
    const reachable = this.reachableCells();
    const deployPreview = this.deploymentPreview();
    const movePreview = this.movePreview();
    const nodes: HTMLButtonElement[] = [];
    for (const cell of state.cells) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.index = String(cell.index);
      button.tabIndex = cell.index === this.focusIndex ? 0 : -1;
      button.className = `sp-bcell sp-bcell--${cell.owner}`;
      button.setAttribute('role', 'gridcell');
      const coord = document.createElement('span');
      coord.className = 'sp-bcell-coord';
      coord.textContent = this.cellCode(cell.row, cell.col);
      button.append(coord);
      let unit = cell.unit;
      if (deployPreview?.has(cell.index)) unit = deployPreview.get(cell.index) ?? null;
      else if (movePreview?.has(cell.index)) unit = movePreview.get(cell.index) ?? null;
      const visible = unit !== null && (unit.army === this.viewArmy() || unit.revealed);
      if (cell.terrain) {
        this.renderTerrainFace(button, cell.terrain, cell.owner, visible ? unit : null);
      } else if (unit && visible) {
        this.renderUnitFace(button, unit);
      } else {
        this.renderForestBack(button, cell.owner);
      }
      if (active.has(cell.index)) button.classList.add('is-active');
      if (this.aiTrace.includes(cell.index)) button.classList.add('is-last');
      if (this.swap === cell.index) button.classList.add('is-swap');
      const arrow = reachable.get(cell.index);
      if (arrow) {
        button.classList.add('is-reachable');
        const marker = document.createElement('span');
        marker.className = 'sp-bcell-arrow';
        marker.setAttribute('aria-hidden', 'true');
        marker.textContent = arrow;
        button.append(marker);
      }
      const contentLabel = cell.terrain
        ? this.t(terrainLabelKey(cell.terrain))
        : unit
          ? UNIT_SPECS[unit.spec].name
          : this.t('boardForestCard');
      button.setAttribute('aria-label', `${this.cellCode(cell.row, cell.col)}, ${this.armyName(cell.owner)}, ${contentLabel}`);
      nodes.push(button);
    }
    this.options.grid.replaceChildren(...nodes);
  }

  private unitArt(spec: UnitSpec): SVGSVGElement {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 48 28');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', `#${artId(spec)}`);
    svg.append(use);
    return svg;
  }

  private statRow(spec: UnitSpec): HTMLElement {
    const stats = document.createElement('span');
    stats.className = 'sp-bcard-stats';
    const armor = document.createElement('span');
    armor.className = 'sp-bcard-stat sp-bcard-stat--armor';
    armor.textContent = `▲${spec.armor}`;
    const fire = document.createElement('span');
    fire.className = 'sp-bcard-stat sp-bcard-stat--fire';
    fire.textContent = `✦${spec.firepower}`;
    stats.append(armor, fire);
    return stats;
  }

  private renderUnitFace(button: HTMLButtonElement, unit: BoardUnit): void {
    const spec = UNIT_SPECS[unit.spec];
    button.classList.add('sp-bcell--unit', `sp-bcell--${unit.army}`, 'sp-bcard');
    const band = document.createElement('span');
    band.className = 'sp-bcard-band';
    const name = document.createElement('span');
    name.className = 'sp-bcard-name';
    name.textContent = spec.short;
    const points = document.createElement('span');
    points.className = 'sp-bcard-points';
    points.textContent = String(spec.points);
    band.append(name, points);
    const art = document.createElement('span');
    art.className = 'sp-bcard-art';
    art.setAttribute('aria-hidden', 'true');
    art.append(this.unitArt(spec));
    button.append(band, art, this.statRow(spec));
  }

  private renderTerrainFace(button: HTMLButtonElement, kind: TerrainKind, owner: Army, unit: BoardUnit | null): void {
    button.classList.add('sp-bcell--terrain', `sp-terrain--${kind}`);
    const emblem = document.createElement('span');
    emblem.className = 'sp-bcell-emblem sp-bcell-emblem--corner';
    emblem.textContent = owner === 'us' ? '★' : '✚';
    const terrainLabel = document.createElement('span');
    terrainLabel.className = 'sp-bcell-terrain';
    terrainLabel.textContent = this.t(terrainLabelKey(kind));
    button.append(emblem, terrainLabel);
    if (unit) {
      const name = document.createElement('span');
      name.className = 'sp-bcard-name';
      name.textContent = UNIT_SPECS[unit.spec].short;
      button.append(name, this.statRow(UNIT_SPECS[unit.spec]));
    }
  }

  private renderForestBack(button: HTMLButtonElement, owner: Army): void {
    button.classList.add('sp-bforest');
    const emblem = document.createElement('span');
    emblem.className = 'sp-bcell-emblem sp-bforest-emblem';
    emblem.textContent = owner === 'us' ? '★' : '✚';
    button.append(emblem);
  }

  private renderSquads(): void {
    const state = this.state;
    if (!state) return;
    const own = this.viewArmy();
    const enemy = otherArmy(own);
    const container = this.options.squads;
    container.replaceChildren();
    const ownTitle = document.createElement('h3');
    ownTitle.textContent = this.t('boardYourSquad');
    const ownList = document.createElement('ul');
    ownList.className = 'sp-board-squad-list';
    for (const unit of state.squads[own]) {
      const spec = UNIT_SPECS[unit.spec];
      const item = document.createElement('li');
      item.className = 'sp-board-squad-item';
      const art = document.createElement('span');
      art.className = 'sp-board-squad-art';
      art.setAttribute('aria-hidden', 'true');
      art.append(this.unitArt(spec));
      const text = document.createElement('span');
      text.textContent = `${spec.name} · ▲${spec.armor} ✦${spec.firepower} · ${unit.revealed ? this.t('boardRevealed') : this.t('boardHidden')}${unit.blocked ? ` · ${this.t('boardBlocked')}` : ''}`;
      item.append(art, text);
      ownList.append(item);
    }
    if (state.squads[own].length === 0) {
      const item = document.createElement('li');
      item.textContent = this.t('boardNoUnits');
      ownList.append(item);
    }
    const enemyTitle = document.createElement('h3');
    const enemyRemaining = state.squads[enemy].length;
    enemyTitle.textContent = `${this.t('boardEnemySquad')} · ${this.t('boardEnemyCount', { n: enemyRemaining })}`;
    const enemyList = document.createElement('ul');
    enemyList.className = 'sp-board-squad-list';
    for (const cell of state.cells) {
      if (cell.unit?.army !== enemy || !cell.unit.revealed) continue;
      const spec = UNIT_SPECS[cell.unit.spec];
      const item = document.createElement('li');
      item.className = 'sp-board-squad-item';
      const art = document.createElement('span');
      art.className = 'sp-board-squad-art';
      art.setAttribute('aria-hidden', 'true');
      art.append(this.unitArt(spec));
      const text = document.createElement('span');
      text.textContent = `${spec.name} · ▲${spec.armor} ✦${spec.firepower} · ${this.cellCode(cell.row, cell.col)}`;
      item.append(art, text);
      enemyList.append(item);
    }
    container.append(ownTitle, ownList, enemyTitle, enemyList);
  }

  private button(label: string, onClick: () => void, options: { primary?: boolean; disabled?: boolean } = {}): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `ag-button${options.primary ? ' ag-button--primary' : ''}`;
    button.textContent = label;
    button.disabled = Boolean(options.disabled);
    button.addEventListener('click', onClick);
    return button;
  }

  private note(text: string): HTMLParagraphElement {
    const paragraph = document.createElement('p');
    paragraph.className = 'sp-board-note';
    paragraph.textContent = text;
    return paragraph;
  }

  private renderActions(): void {
    const state = this.state;
    if (!state) return;
    const container = this.options.actions;
    container.replaceChildren();
    if (this.mode === 'squad') {
      this.renderSquadBuilder(container);
      return;
    }
    if (this.mode === 'deploy') {
      container.append(
        this.note(this.t('boardDeployHint')),
        this.button(this.t('boardBegin'), () => this.finishDeployment(), { primary: true }),
        this.button(this.t('boardChangeSquad'), () => {
          this.mode = 'squad';
          this.deployment = [];
          this.swap = null;
          this.render();
        }),
      );
      return;
    }
    if (this.mode === 'terrain') {
      this.renderTerrainStep(container);
      return;
    }
    if (state.phase === 'over') {
      container.append(this.note(this.t('boardBattleOver')));
      return;
    }
    if (state.turn !== this.viewArmy()) {
      container.append(this.note(this.t('boardEnemyThinking')));
      return;
    }
    const pending = state.pending;
    if (pending?.kind === 'light') {
      container.append(
        this.note(this.t('boardLightHint')),
        this.button(this.t('boardSkipFire'), () => {
          const current = this.state;
          if (!current) return;
          skipLight(current);
          this.afterAction();
        }),
      );
      return;
    }
    if (pending?.kind === 'move') {
      container.append(this.note(pending.afterExplore ? this.t('boardMoveAfterExplore') : this.t('boardMoveHint')));
      const indices = quadrantCells(state, pending.quadrant);
      if (indices.every(index => !cellAt(state, index).unit)) container.append(this.note(this.t('boardMoveEmpty')));
      const list = document.createElement('ul');
      list.className = 'sp-board-slot-list';
      indices.forEach((cellIndex, slot) => {
        const cell = cellAt(state, cellIndex);
        const source = this.moveAssignment[slot];
        const unit = source === undefined ? cell.unit : cellAt(state, source).unit;
        const fixed = !isPassable(cell) || Boolean(unit?.blocked) || Boolean(source !== undefined && !isPassable(cellAt(state, source)));
        const label = cell.terrain
          ? this.t(terrainLabelKey(cell.terrain))
          : unit
            ? UNIT_SPECS[unit.spec].name
            : this.t('boardForestCard');
        const item = document.createElement('li');
        const slotButton = this.button(`${this.cellCode(cell.row, cell.col)} · ${label}`, () =>
          this.swapQuadrantCell(cellIndex, pending.quadrant),
        );
        slotButton.classList.add('sp-board-slot');
        if (fixed) slotButton.classList.add('is-fixed');
        if (this.swap === cellIndex) slotButton.classList.add('is-selected');
        item.append(slotButton);
        list.append(item);
      });
      container.append(list);
      const blocked = indices.some(
        index => Boolean(cellAt(state, index).terrain || cellAt(state, index).unit?.blocked),
      );
      container.append(
        this.button(this.t('boardRotate'), () => this.rotateMove(pending.quadrant), { disabled: blocked }),
        this.button(this.t('boardConfirmMove'), () => this.confirmMove(), { primary: true }),
        this.button(pending.afterExplore ? this.t('boardSkipMove') : this.t('boardCancel'), () => this.cancelMove()),
      );
      return;
    }
    if (pending?.kind === 'fire') {
      this.renderFirePanel(container, pending.targetIndex);
      return;
    }
    if (this.armed) {
      const key = this.armed === 'move' ? 'boardPickQuadrant' : this.armed === 'explore' ? 'boardPickExplore' : 'boardPickSearch';
      container.append(this.note(this.t(key)), this.button(this.t('boardCancel'), () => {
        this.armed = null;
        this.render();
      }));
      return;
    }
    const actions = availableActions(state, this.viewArmy());
    const hasAction = actions.moveQuadrants.length + actions.exploreQuadrants.length + actions.searchTargets.length > 0;
    container.append(
      this.button(this.t('boardMove'), () => {
        this.armed = 'move';
        this.render();
      }, { disabled: actions.moveQuadrants.length === 0 }),
      this.button(this.t('boardExplore'), () => {
        this.armed = 'explore';
        this.render();
      }, { disabled: actions.exploreQuadrants.length === 0 }),
      this.button(this.t('boardSearch'), () => {
        this.armed = 'search';
        this.render();
      }, { disabled: actions.searchTargets.length === 0 }),
    );
    if (!hasAction) {
      container.append(this.button(this.t('boardPass'), () => {
        const current = this.state;
        if (!current) return;
        // No legal action: hand the turn over through the move/pass rules.
        this.sound('select');
        this.passWithoutAction(current);
      }));
    }
  }

  private passWithoutAction(state: BoardState): void {
    // The rulebook has no explicit pass: when nothing is legal we simply hand
    // the turn over, which is the only way to keep the battle moving.
    passTurn(state);
    this.afterAction();
  }

  private renderSquadBuilder(container: HTMLElement): void {
    const state = this.state;
    if (!state) return;
    const scenario = SCENARIOS[state.scenario];
    const points = squadPoints(this.selection);
    const scenarioRow = document.createElement('div');
    scenarioRow.className = 'sp-board-chips';
    for (const id of ['skirmish', 'battle', 'greatBattle'] as const) {
      const chip = this.button(this.t(scenarioKey(id)), () => this.setScenario(id));
      chip.classList.add('sp-board-chip');
      if (state.scenario === id) chip.classList.add('is-selected');
      scenarioRow.append(chip);
    }
    const ambushChip = this.button(this.t(state.variants.ambush ? 'boardAmbushOn' : 'boardAmbushOff'), () => {
      setAmbush(state, !state.variants.ambush);
      this.render();
    });
    ambushChip.classList.add('sp-board-chip');
    if (state.variants.ambush) ambushChip.classList.add('is-selected');
    scenarioRow.append(ambushChip);
    container.append(scenarioRow);
    container.append(
      this.note(this.t('boardSquadHint', { points: scenario.points, max: scenario.maxUnits })),
      this.note(this.t('boardSquadPoints', { points, max: scenario.points, units: this.selection.length, maxUnits: scenario.maxUnits })),
    );
    if (this.selection.length > 0) {
      const chips = document.createElement('div');
      chips.className = 'sp-board-chips';
      this.selection.forEach((id, i) => {
        const chip = this.button(UNIT_SPECS[id].name, () => {
          this.selection.splice(i, 1);
          this.render();
        });
        chip.classList.add('sp-board-chip');
        chips.append(chip);
      });
      container.append(chips);
    }
    const list = document.createElement('div');
    list.className = 'sp-board-unit-list';
    const seen = new Set<UnitId>();
    for (const id of UNIT_ROSTER[this.setupArmy]) {
      if (seen.has(id)) continue;
      seen.add(id);
      const spec = UNIT_SPECS[id];
      const available = rosterCount(this.setupArmy, id);
      const selected = this.selection.filter(entry => entry === id).length;
      const disabled =
        selected >= available ||
        this.selection.length >= scenario.maxUnits ||
        points + spec.points > scenario.points;
      const button = this.button(`${spec.name} · ▲${spec.armor} ✦${spec.firepower} · ${spec.points} pt (${selected}/${available})`, () => {
        this.selection.push(id);
        this.render();
      }, { disabled });
      button.classList.add('sp-board-unit');
      list.append(button);
    }
    container.append(list);
    container.append(
      this.button(this.t('boardDeploy'), () => {
        const current = this.state;
        if (!current) return;
        const result = setSquad(current, this.setupArmy, this.selection);
        if (!result.ok) {
          this.render();
          return;
        }
        drawTerrain(current, this.setupArmy);
        if (!this.hotseat) drawTerrain(current, ENEMY);
        this.mode = 'terrain';
        this.terrainChoice = 0;
        this.swap = null;
        this.sound('select');
        this.render();
      }, { primary: true, disabled: this.selection.length === 0 || points > scenario.points }),
    );
  }

  private setScenario(id: ScenarioId): void {
    const state = this.state;
    if (!state || state.phase !== 'squad') return;
    if (state.squads.us.length > 0 || state.squads.de.length > 0) return;
    this.state = createBoard({ seed: state.seed, scenario: id });
    this.selection = [];
    this.sound('select');
    this.render();
  }

  private renderTerrainStep(container: HTMLElement): void {
    const state = this.state;
    if (!state) return;
    const hand = state.terrainHands[this.setupArmy];
    if (hand.length === 0) {
      container.append(
        this.note(this.t('boardTerrainDone')),
        this.button(this.t('boardDeployUnits'), () => {
          const current = this.state;
          if (!current) return;
          this.mode = 'deploy';
          const row = deploymentRow(current, this.setupArmy);
          this.deployment = this.selection.map((_, i) => row * current.cols + i);
          this.swap = null;
          this.render();
        }, { primary: true }),
      );
      return;
    }
    container.append(this.note(this.t('boardTerrainHint')));
    const chips = document.createElement('div');
    chips.className = 'sp-board-chips';
    const active = Math.min(this.terrainChoice, hand.length - 1);
    hand.forEach((card, i) => {
      const chip = this.button(this.t(terrainLabelKey(card)), () => {
        this.terrainChoice = i;
        this.render();
      });
      chip.classList.add('sp-board-chip');
      if (active === i) chip.classList.add('is-selected');
      chips.append(chip);
    });
    container.append(chips);
    container.append(this.button(this.t('boardTerrainAuto'), () => this.autoPlacePlayerTerrain()));
  }

  private placePlayerTerrain(index: number): void {
    const state = this.state;
    if (!state) return;
    const hand = state.terrainHands[this.setupArmy];
    if (hand.length === 0) return;
    const cell = cellAt(state, index);
    if (cell.row === 0 || cell.row === state.rows - 1 || cell.terrain || cell.unit) return;
    placeTerrain(state, this.setupArmy, Math.min(this.terrainChoice, hand.length - 1), index);
    this.terrainChoice = 0;
    this.sound('select');
    this.render();
  }

  private autoPlacePlayerTerrain(): void {
    const state = this.state;
    if (!state) return;
    while (state.terrainHands[this.setupArmy].length > 0) {
      const cell = state.cells.find(
        candidate => candidate.row > 0 && candidate.row < state.rows - 1 && !candidate.terrain && !candidate.unit,
      );
      if (!cell) break;
      placeTerrain(state, this.setupArmy, 0, cell.index);
    }
    this.terrainChoice = 0;
    this.render();
  }

  private renderFirePanel(container: HTMLElement, targetIndex: number): void {
    const state = this.state;
    if (!state) return;
    const targetCell = cellAt(state, targetIndex);
    const target = targetCell.unit;
    if (!target) return;
    const targetSpec = UNIT_SPECS[target.spec];
    const attackers = this.attackersFor(targetIndex);
    container.append(
      this.note(this.t('boardFireTarget', { unit: targetSpec.name, cell: this.cellCode(targetCell.row, targetCell.col) })),
    );
    if (attackers.length === 0) {
      container.append(
        this.note(this.t('boardNoAttacker')),
        this.button(this.t('boardSkipFire'), () => this.skipFire(), { primary: true }),
      );
      return;
    }
    if (this.attackerIndex === null) {
      container.append(this.note(this.t('boardPickAttacker')));
      container.append(this.button(this.t('boardSkipFire'), () => this.skipFire()));
      return;
    }
    const attackerCell = cellAt(state, this.attackerIndex);
    const attacker = attackerCell.unit;
    if (!attacker) return;
    const hand = firingHand(state, this.attackerIndex, targetIndex);
    const odds = Math.round(hitChance(hand) * 100);
    container.append(
      this.note(this.t('boardFireHand', {
        attacker: UNIT_SPECS[attacker.spec].name,
        range: hand.missRange,
        armor: hand.missArmor,
        hit: hand.hit,
        total: hand.total,
      })),
      this.note(this.t('boardFireOdds', { odds })),
    );
    this.renderFiringHand(container, hand);
    container.append(
      this.button(this.t('boardFire'), () => this.fire(), { primary: true }),
      this.button(this.t('boardSkipFire'), () => this.skipFire()),
    );
  }

  private renderFiringHand(container: HTMLElement, hand: FiringHand): void {
    const row = document.createElement('div');
    row.className = 'sp-firing-hand';
    const add = (count: number, kind: string, labelKey: string): void => {
      if (count <= 0) return;
      const chip = document.createElement('span');
      chip.className = `sp-firing-card sp-firing-card--${kind}`;
      chip.textContent = `${count}× ${this.t(labelKey)}`;
      row.append(chip);
    };
    add(hand.hit, 'hit', 'boardCardHit');
    add(hand.missRange, 'range', 'boardCardMissRange');
    add(hand.missArmor, 'armor', 'boardCardMissArmor');
    container.append(row);
  }

  private renderLog(): void {
    const state = this.state;
    if (!state) return;
    const container = this.options.log;
    container.replaceChildren();
    const entries = state.log.slice(-12).reverse();
    for (const entry of entries) {
      const item = document.createElement('li');
      item.textContent = this.logText(entry);
      container.append(item);
    }
  }

  private logText(entry: BoardLogEntry): string {
    switch (entry.kind) {
      case 'turn':
        return this.t('boardLogTurn', { army: this.armyName(entry.army), round: entry.round });
      case 'squad':
        return this.t('boardLogSquad', {
          army: this.armyName(entry.army),
          units: entry.units.map(id => UNIT_SPECS[id].name).join(', '),
          points: entry.points,
        });
      case 'deploy':
        return this.t('boardLogDeploy', { army: this.armyName(entry.army) });
      case 'move':
        return this.t('boardLogMove', { army: this.armyName(entry.army), cell: this.anchorCode(entry.quadrant) });
      case 'exploreGained':
        return this.t('boardLogExploreGained', { army: this.armyName(entry.army), cell: this.anchorCode(entry.quadrant) });
      case 'exploreFound':
        return this.t('boardLogExploreFound', {
          army: this.armyName(entry.army),
          unit: UNIT_SPECS[entry.unit].name,
          cell: this.cellCode(entry.row, entry.col),
        });
      case 'searchEmpty':
        return this.t('boardLogSearchEmpty', { cell: this.cellCode(entry.row, entry.col) });
      case 'searchFound':
        return this.t('boardLogSearchFound', {
          unit: UNIT_SPECS[entry.unit].name,
          cell: this.cellCode(entry.row, entry.col),
        });
      case 'fire':
        return this.t('boardLogFire', {
          attacker: UNIT_SPECS[entry.attacker].name,
          target: UNIT_SPECS[entry.target].name,
          range: entry.range,
          result: entry.hit ? this.t('boardLogHit') : this.t('boardLogMiss'),
          card: this.t(
            entry.drawn === 'hit' ? 'boardCardHit' : entry.drawn === 'missRange' ? 'boardCardMissRange' : 'boardCardMissArmor',
          ),
        });
      case 'destroyed':
        return this.t('boardLogDestroyed', { unit: UNIT_SPECS[entry.unit].name });
      case 'pass':
        return this.t('boardLogPass', { army: this.armyName(entry.army) });
      case 'ambush':
        return this.t('boardLogAmbush', { army: this.armyName(entry.army) });
      case 'draw':
        return this.t('boardLogDraw');
      case 'victory':
        return this.t('boardLogVictory', {
          army: this.armyName(entry.army),
          reason: this.t(entry.reason === 'supply' ? 'boardReasonSupply' : 'boardReasonSquad'),
        });
      default:
        return '';
    }
  }

  private renderResult(): void {
    const state = this.state;
    if (!state) return;
    const over = state.phase === 'over';
    this.options.result.hidden = !over;
    if (!over) return;
    const winner = state.winner;
    this.options.resultTitle.textContent =
      winner === null ? this.t('boardDrawTitle') : this.t(winner === 'us' ? 'boardVictoryUs' : 'boardVictoryDe');
    this.options.resultReason.textContent =
      winner === null
        ? this.t('boardReasonRounds')
        : this.t(state.winReason === 'supply' ? 'boardReasonSupply' : 'boardReasonSquad');
    if (!this.resultAnnounced) {
      this.resultAnnounced = true;
      this.sound(winner === 'us' ? 'win' : 'lose');
    }
  }

  // ---- Interactions ------------------------------------------------------

  /**
   * Quadrants overlap, so a click can belong to several legal 2x2 groups. Prefer
   * the group anchored on the clicked cell (click the top-left corner to be exact),
   * otherwise the nearest anchor.
   */
  private pickQuadrant(index: number, valid: readonly number[]): number | null {
    const state = this.state;
    if (!state) return null;
    const candidates = quadrantsContaining(state, index).filter(quadrant => valid.includes(quadrant));
    const first = candidates[0];
    if (first === undefined) return null;
    const anchor = quadrantAt(state, index);
    if (candidates.includes(anchor)) return anchor;
    const cell = cellAt(state, index);
    let best: number = first;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const quadrant of candidates) {
      const topLeft = quadrantCells(state, quadrant)[0];
      if (topLeft === undefined) continue;
      const anchorCell = cellAt(state, topLeft);
      const distance = Math.abs(anchorCell.row - cell.row) + Math.abs(anchorCell.col - cell.col);
      if (distance < bestDistance || (distance === bestDistance && quadrant < best)) {
        bestDistance = distance;
        best = quadrant;
      }
    }
    return best;
  }

  private onCellClick(index: number): void {
    const state = this.state;
    if (!state) return;
    if (!this.options.handoff.hidden) return;
    this.focusIndex = index;
    if (this.mode === 'deploy') {
      this.swapDeployment(index);
      return;
    }
    if (this.mode === 'terrain') {
      this.placePlayerTerrain(index);
      return;
    }
    if (state.phase !== 'playing' || state.turn !== this.viewArmy()) return;
    const pending = state.pending;
    if (pending?.kind === 'light') {
      if (!lightTargets(state, pending.lightIndex).includes(index)) return;
      lightSearch(state, index);
      this.attackerIndex = state.pending?.kind === 'fire' ? (state.pending.requiredAttacker ?? null) : null;
      this.sound('select');
      this.afterAction();
      return;
    }
    if (pending?.kind === 'move') {
      this.swapQuadrantCell(index, pending.quadrant);
      return;
    }
    if (pending?.kind === 'fire') {
      if (!this.attackersFor(pending.targetIndex).includes(index)) return;
      this.attackerIndex = index;
      this.sound('select');
      this.render();
      return;
    }
    if (this.armed === 'move') {
      const quadrant = this.pickQuadrant(index, availableActions(state, this.viewArmy()).moveQuadrants);
      if (quadrant === null) return;
      startMove(state, quadrant);
      this.armed = null;
      this.moveAssignment = quadrantCells(state, quadrant);
      const clicked = cellAt(state, index);
      this.swap = clicked.unit && !clicked.unit.blocked ? index : null;
      this.sound('move');
      this.render();
      return;
    }
    if (this.armed === 'explore') {
      const quadrant = this.pickQuadrant(index, availableActions(state, this.viewArmy()).exploreQuadrants);
      if (quadrant === null) return;
      exploreQuadrant(state, quadrant);
      this.armed = null;
      this.swap = null;
      if (state.pending?.kind === 'move') {
        this.moveAssignment = quadrantCells(state, quadrant);
      }
      this.sound('move');
      this.afterAction();
      return;
    }
    if (this.armed === 'search') {
      if (!availableActions(state, this.viewArmy()).searchTargets.includes(index)) return;
      searchCell(state, index);
      this.armed = null;
      this.attackerIndex = null;
      this.sound('select');
      this.afterAction();
    }
  }

  private swapDeployment(index: number): void {
    const state = this.state;
    if (!state) return;
    const row = state.rows - 1;
    if (cellAt(state, index).row !== row) return;
    if (this.swap === null) {
      this.swap = index;
    } else if (this.swap === index) {
      this.swap = null;
    } else {
      const first = this.swap;
      const a = this.deployment.indexOf(first);
      const b = this.deployment.indexOf(index);
      if (a >= 0 && b >= 0) {
        const temp = this.deployment[a] ?? index;
        this.deployment[a] = this.deployment[b] ?? first;
        this.deployment[b] = temp;
      } else if (a >= 0) {
        this.deployment[a] = index;
      } else if (b >= 0) {
        this.deployment[b] = first;
      }
      this.swap = null;
    }
    this.render();
  }

  private swapQuadrantCell(index: number, quadrant: number): void {
    const state = this.state;
    if (!state) return;
    const indices = quadrantCells(state, quadrant);
    const slot = indices.indexOf(index);
    if (slot < 0) return;
    if (this.swap === null) {
      if (this.slotFixed(slot, quadrant)) return;
      this.swap = index;
      this.render();
      return;
    }
    if (this.swap === index) {
      this.swap = null;
      this.render();
      return;
    }
    const firstSlot = indices.indexOf(this.swap);
    if (firstSlot < 0 || this.slotFixed(firstSlot, quadrant) || this.slotFixed(slot, quadrant)) {
      this.swap = null;
      this.render();
      return;
    }
    const sourceA = this.moveAssignment[firstSlot] ?? index;
    const sourceB = this.moveAssignment[slot] ?? this.swap;
    this.moveAssignment[firstSlot] = sourceB;
    this.moveAssignment[slot] = sourceA;
    this.swap = null;
    this.sound('select');
    this.render();
  }

  /** A slot whose content cannot move: blocked heavy or impassable terrain. */
  private slotFixed(position: number, quadrant: number): boolean {
    const state = this.state;
    if (!state) return true;
    const indices = quadrantCells(state, quadrant);
    const cellIndex = indices[position];
    if (cellIndex === undefined) return true;
    if (!isPassable(cellAt(state, cellIndex)) || cellAt(state, cellIndex).unit?.blocked) return true;
    const source = this.moveAssignment[position];
    if (source === undefined) return true;
    return Boolean(!isPassable(cellAt(state, source)) || cellAt(state, source).unit?.blocked);
  }

  /** Destination cells for the selected card, with a direction arrow. */
  private reachableCells(): Map<number, string> {
    const map = new Map<number, string>();
    const state = this.state;
    const pending = state?.pending;
    if (!state || !pending || pending.kind !== 'move' || this.swap === null) return map;
    const indices = quadrantCells(state, pending.quadrant);
    const firstSlot = indices.indexOf(this.swap);
    if (firstSlot < 0 || this.slotFixed(firstSlot, pending.quadrant)) return map;
    const source = cellAt(state, this.swap);
    indices.forEach((cellIndex, slot) => {
      if (slot === firstSlot || this.slotFixed(slot, pending.quadrant)) return;
      const cell = cellAt(state, cellIndex);
      map.set(cellIndex, arrowGlyph(source.row, source.col, cell.row, cell.col));
    });
    return map;
  }

  private confirmMove(): void {
    const state = this.state;
    if (!state) return;
    applyMove(state, this.moveAssignment);
    this.moveAssignment = [];
    this.swap = null;
    this.sound('move');
    this.afterAction();
  }

  private rotateMove(quadrant: number): void {
    const state = this.state;
    if (!state) return;
    const indices = quadrantCells(state, quadrant);
    if (indices.some(index => !isPassable(cellAt(state, index)) || cellAt(state, index).unit?.blocked)) return;
    this.moveAssignment = this.moveAssignment.map(
      (_, slot) => this.moveAssignment[(slot + 1) % 4] ?? indices[slot] ?? 0,
    );
    this.swap = null;
    this.sound('select');
    this.render();
  }

  private cancelMove(): void {
    const state = this.state;
    if (!state) return;
    const pending = state.pending;
    declineMove(state);
    this.moveAssignment = [];
    this.swap = null;
    this.render();
    if (!pending || pending.kind !== 'move' || pending.afterExplore) this.scheduleAi();
  }

  private fire(): void {
    const state = this.state;
    if (!state || this.attackerIndex === null) return;
    const before = state.log.length;
    fireAt(state, this.attackerIndex);
    this.attackerIndex = null;
    this.sound(state.log.slice(before).some(entry => entry.kind === 'destroyed') ? 'hit' : 'miss');
    this.afterAction();
  }

  private skipFire(): void {
    const state = this.state;
    if (!state) return;
    declineFire(state);
    this.attackerIndex = null;
    this.afterAction();
  }

  private finishDeployment(): void {
    const state = this.state;
    if (!state || this.mode !== 'deploy') return;
    const army = this.setupArmy;
    deploySquad(state, army, this.deployment);
    this.deployment = [];
    this.swap = null;
    this.sound('select');
    if (this.hotseat) {
      if (army === 'us') {
        this.setupArmy = 'de';
        this.selection = [];
        this.mode = 'squad';
        this.showHandoff('de');
        this.render();
        return;
      }
      this.mode = 'playing';
      this.showHandoff(state.turn);
      this.render();
      return;
    }
    // Solo game: the computer picks its squad, terrain and deployment.
    const aiSquad = autoSquad(state, ENEMY);
    setSquad(state, ENEMY, aiSquad);
    placeAiTerrain(state);
    deploySquad(state, ENEMY, aiSquad.map((_, i) => i));
    this.mode = 'playing';
    this.selection = [];
    this.render();
  }

  private afterAction(): void {
    this.aiTrace = [];
    this.render();
    if (this.hotseat) {
      const state = this.state;
      if (state && state.phase === 'playing' && state.pending === null) this.showHandoff(state.turn);
      return;
    }
    this.scheduleAi();
  }

  /** Army whose side of the table is shown: the human in solo, the active player in hotseat. */
  private viewArmy(): Army {
    if (!this.hotseat) return PLAYER;
    const state = this.state;
    if (state && state.phase === 'playing') return state.turn;
    return this.setupArmy;
  }

  private showHandoff(army: Army): void {
    this.options.handoffTitle.textContent = this.t(army === 'us' ? 'boardHandoffUs' : 'boardHandoffDe');
    this.options.handoff.hidden = false;
    this.options.handoffButton.focus();
  }

  private acceptHandoff(): void {
    this.options.handoff.hidden = true;
    this.render();
  }

  /** Debug/test helper: sets the battle up if needed and plays it to the end. */
  fastForward(): void {
    const state = this.state;
    if (!state) return;
    this.clearAiTimer();
    if (state.phase === 'squad' || state.phase === 'deploy') {
      if (state.squads.us.length === 0) setSquad(state, PLAYER, autoSquad(state, PLAYER));
      if (state.squads.de.length === 0) setSquad(state, ENEMY, autoSquad(state, ENEMY));
      if (!state.terrainDrawn.us) drawTerrain(state, PLAYER);
      if (!state.terrainDrawn.de) drawTerrain(state, ENEMY);
      while (state.terrainHands.us.length > 0) {
        const cell = state.cells.find(
          candidate => candidate.row > 0 && candidate.row < state.rows - 1 && !candidate.terrain && !candidate.unit,
        );
        if (!cell) break;
        placeTerrain(state, PLAYER, 0, cell.index);
      }
      if (!state.deployed.us) {
        const row = state.rows - 1;
        deploySquad(state, PLAYER, state.squads.us.map((_, i) => row * state.cols + i));
      }
      if (!state.deployed.de) {
        placeAiTerrain(state);
        deploySquad(state, ENEMY, state.squads.de.map((_, i) => i));
      }
      this.mode = 'playing';
    }
    let guard = 0;
    while (state.phase === 'playing' && guard < 500) {
      runAiTurn(state);
      guard += 1;
    }
    this.aiTrace = this.traceLastAction();
    this.render();
  }

  /** Cells touched by the last enemy action, so hidden moves stay legible. */
  private traceLastAction(): number[] {
    const state = this.state;
    if (!state) return [];
    for (let i = state.log.length - 1; i >= 0; i -= 1) {
      const entry = state.log[i];
      if (!entry || entry.kind === 'turn') continue;
      switch (entry.kind) {
        case 'move':
        case 'exploreGained':
          return quadrantCells(state, entry.quadrant);
        case 'exploreFound':
        case 'searchEmpty':
        case 'searchFound':
        case 'fire':
          return [entry.row * state.cols + entry.col];
        default:
          return [];
      }
    }
    return [];
  }

  // ---- Debug -------------------------------------------------------------

  snapshot(): Record<string, unknown> {
    const state = this.state;
    const pick = (unit: BoardUnit): Record<string, unknown> => ({
      id: unit.spec,
      name: UNIT_SPECS[unit.spec].name,
      army: unit.army,
      armor: UNIT_SPECS[unit.spec].armor,
      firepower: UNIT_SPECS[unit.spec].firepower,
      points: UNIT_SPECS[unit.spec].points,
      revealed: unit.revealed,
      blocked: unit.blocked,
    });
    if (!state) return { open: this.openFlag, mode: this.mode };
    return {
      open: this.openFlag,
      mode: this.mode,
      hotseat: this.hotseat,
      setupArmy: this.setupArmy,
      viewArmy: this.viewArmy(),
      scenario: state.scenario,
      rows: state.rows,
      cols: state.cols,
      phase: state.phase,
      turn: state.turn,
      round: state.round,
      winner: state.winner,
      winReason: state.winReason,
      pending: state.pending?.kind ?? null,
      armed: this.armed,
      points: squadPoints(this.selection),
      selection: [...this.selection],
      reachableCount: this.reachableCells().size,
      playerSquad: state.squads.us.map(pick),
      enemySquad: state.squads.de.map(pick),
      cells: state.cells.map(cell => ({
        index: cell.index,
        row: cell.row,
        col: cell.col,
        owner: cell.owner,
        unit: cell.unit ? { id: cell.unit.spec, army: cell.unit.army, revealed: cell.unit.revealed } : null,
      })),
      logLength: state.log.length,
      lastLog: state.log.at(-1)?.kind ?? null,
      shots: state.shots,
      hits: state.hits,
      terrain: state.cells.filter(cell => cell.terrain).map(cell => ({ index: cell.index, kind: cell.terrain })),
      terrainHand: state.terrainHands.us.length,
      terrainDeck: state.terrainDeck.length,
    };
  }
}
