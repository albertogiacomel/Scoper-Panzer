// Scope Panzer: pure deterministic engine for the original card-game variant.
// No DOM, no timers, no randomness outside the seeded RNG stored in the state.
// Rules follow the official Scope Panzer rulebook (Skirmish 6x4 scenario, basic game
// plus the superior-armour and heavy-tank advanced rules that need no terrain).

export type Army = 'us' | 'de';
export type ScenarioId = 'skirmish' | 'battle' | 'greatBattle';
export type BoardPhase = 'squad' | 'deploy' | 'playing' | 'over';
export type UnitKind = 'infantry' | 'light' | 'medium' | 'heavy';
export type UnitSpecial = 'stug' | 'openTurret';
export type FiringCard = 'hit' | 'missRange' | 'missArmor';
export type WinReason = 'squad' | 'supply';
export type TerrainKind = 'meadow' | 'hill' | 'lake' | 'mountain';

export interface TerrainSpec {
  id: TerrainKind;
  passable: boolean;
  highGround: boolean;
}

// Advanced terrain cards from the rulebook: flat/high ground and passable/impassable.
export const TERRAIN_SPECS: Record<TerrainKind, TerrainSpec> = {
  meadow: { id: 'meadow', passable: true, highGround: false },
  hill: { id: 'hill', passable: true, highGround: true },
  lake: { id: 'lake', passable: false, highGround: false },
  mountain: { id: 'mountain', passable: false, highGround: true },
};

// Digital terrain deck: the rulebook has 2 Meadow/Hill and 2 Lake/Mountain double-sided
// cards; drawing from an 8-card deck keeps both armies stocked and adds variety.
export const TERRAIN_DECK: readonly TerrainKind[] = [
  'meadow',
  'meadow',
  'hill',
  'hill',
  'lake',
  'lake',
  'mountain',
  'mountain',
];

export type UnitId =
  | 'bazooka'
  | 'atgun'
  | 'stuart'
  | 'hellcat'
  | 'sherman'
  | 'jackson'
  | 'jumbo'
  | 'pershing'
  | 'panzerschreck'
  | 'pak40'
  | 'panzer2'
  | 'panzer3'
  | 'panzer4'
  | 'stug3'
  | 'panther'
  | 'tiger';

export interface UnitSpec {
  id: UnitId;
  name: string;
  /** Compact label for the small card face. */
  short: string;
  army: Army;
  armor: number;
  firepower: number;
  points: number;
  kind: UnitKind;
  special?: UnitSpecial;
}

// Card values are adapted for this digital variant: the rulebook describes the rules,
// while the printed values live on the physical cards. Armour stays in 0..3 and
// firepower in 1..3 so a firing hand never exceeds the 8-card firing deck.
export const UNIT_SPECS: Record<UnitId, UnitSpec> = {
  bazooka: { id: 'bazooka', name: 'M9 Bazooka', short: 'Bazooka', army: 'us', armor: 0, firepower: 2, points: 3, kind: 'infantry' },
  atgun: { id: 'atgun', name: 'M1 AT Gun', short: 'AT Gun', army: 'us', armor: 0, firepower: 3, points: 5, kind: 'infantry' },
  stuart: { id: 'stuart', name: 'M3 Stuart', short: 'Stuart', army: 'us', armor: 1, firepower: 1, points: 2, kind: 'light' },
  hellcat: { id: 'hellcat', name: 'M18 Hellcat', short: 'Hellcat', army: 'us', armor: 1, firepower: 3, points: 4, kind: 'light', special: 'openTurret' },
  sherman: { id: 'sherman', name: 'M4 Sherman', short: 'Sherman', army: 'us', armor: 2, firepower: 2, points: 3, kind: 'medium' },
  jackson: { id: 'jackson', name: 'M36 Jackson', short: 'Jackson', army: 'us', armor: 1, firepower: 3, points: 4, kind: 'light', special: 'openTurret' },
  jumbo: { id: 'jumbo', name: 'M4A3E2 Jumbo', short: 'Jumbo', army: 'us', armor: 3, firepower: 2, points: 6, kind: 'heavy' },
  pershing: { id: 'pershing', name: 'M26 Pershing', short: 'Pershing', army: 'us', armor: 3, firepower: 3, points: 7, kind: 'heavy' },
  panzerschreck: { id: 'panzerschreck', name: 'Panzerschreck', short: 'Schreck', army: 'de', armor: 0, firepower: 2, points: 3, kind: 'infantry' },
  pak40: { id: 'pak40', name: 'PaK 40', short: 'PaK 40', army: 'de', armor: 0, firepower: 3, points: 5, kind: 'infantry' },
  panzer2: { id: 'panzer2', name: 'Panzer II', short: 'Pz II', army: 'de', armor: 1, firepower: 1, points: 2, kind: 'light' },
  panzer3: { id: 'panzer3', name: 'Panzer III', short: 'Pz III', army: 'de', armor: 1, firepower: 2, points: 3, kind: 'light' },
  panzer4: { id: 'panzer4', name: 'Panzer IV', short: 'Pz IV', army: 'de', armor: 2, firepower: 2, points: 3, kind: 'medium' },
  stug3: { id: 'stug3', name: 'StuG III', short: 'StuG III', army: 'de', armor: 2, firepower: 3, points: 4, kind: 'medium', special: 'stug' },
  panther: { id: 'panther', name: 'PzV Panther', short: 'Panther', army: 'de', armor: 2, firepower: 3, points: 5, kind: 'medium' },
  tiger: { id: 'tiger', name: 'PzVI Tiger', short: 'Tiger', army: 'de', armor: 3, firepower: 3, points: 7, kind: 'heavy' },
};

// Exactly the 9 cards of each army from the rulebook components list.
export const UNIT_ROSTER: Record<Army, readonly UnitId[]> = {
  us: ['bazooka', 'atgun', 'stuart', 'hellcat', 'sherman', 'sherman', 'jackson', 'jumbo', 'pershing'],
  de: ['panzerschreck', 'pak40', 'panzer2', 'panzer3', 'panzer4', 'panzer4', 'stug3', 'panther', 'tiger'],
};

export interface Scenario {
  id: ScenarioId;
  rows: number;
  cols: number;
  points: number;
  maxUnits: number;
  /** Terrain cards each army deploys: 1 in Skirmish, 2 in the larger battles. */
  terrainCards: number;
}

export const SCENARIOS: Record<ScenarioId, Scenario> = {
  skirmish: { id: 'skirmish', rows: 6, cols: 4, points: 12, maxUnits: 4, terrainCards: 1 },
  battle: { id: 'battle', rows: 6, cols: 5, points: 16, maxUnits: 5, terrainCards: 2 },
  greatBattle: { id: 'greatBattle', rows: 5, cols: 6, points: 20, maxUnits: 6, terrainCards: 2 },
};

export const DEFAULT_SCENARIO: ScenarioId = 'skirmish';

/** Digital safeguard: the rulebook has no draws, but two passive players could
 * shuffle forever. After this many rounds the battle ends as a draw. */
export const ROUND_LIMIT = 60;

export interface BoardUnit {
  uid: number;
  spec: UnitId;
  army: Army;
  revealed: boolean;
  /** Heavy tank that fired: it cannot move on its next turn until it stops firing. */
  blocked: boolean;
  lastFireRound: number | null;
  lastTargetCell: number | null;
  lastTargetUid: number | null;
  consecutive: number;
}

export interface BoardCell {
  index: number;
  row: number;
  col: number;
  owner: Army;
  unit: BoardUnit | null;
  terrain: TerrainKind | null;
  /** A search already came up empty here; cleared when the card contents change. */
  searched: boolean;
}

/** Last shot of the game, used by the flank and rear attack bonuses. */
export interface LastShot {
  army: Army;
  turnIndex: number;
  attackerUid: number;
  attackerCell: number;
  targetUid: number;
  targetCell: number;
}

export interface BoardVariants {
  /** Ambushes variant: exploring into enemy units reveals your own units too. */
  ambush: boolean;
}

export type BoardPending =
  | { kind: 'move'; army: Army; quadrant: number; afterExplore: boolean }
  | { kind: 'light'; army: Army; quadrant: number; lightIndex: number }
  | { kind: 'fire'; army: Army; targetIndex: number; requiredAttacker?: number };

export type BoardLogEntry =
  | { kind: 'turn'; army: Army; round: number }
  | { kind: 'squad'; army: Army; units: UnitId[]; points: number }
  | { kind: 'deploy'; army: Army }
  | { kind: 'move'; army: Army; quadrant: number }
  | { kind: 'exploreGained'; army: Army; quadrant: number }
  | { kind: 'exploreFound'; army: Army; unit: UnitId; enemy: Army; row: number; col: number }
  | { kind: 'searchEmpty'; army: Army; row: number; col: number }
  | { kind: 'searchFound'; army: Army; unit: UnitId; enemy: Army; row: number; col: number }
  | {
      kind: 'fire';
      army: Army;
      attacker: UnitId;
      target: UnitId;
      range: number;
      hand: FiringHand;
      drawn: FiringCard;
      hit: boolean;
      row: number;
      col: number;
    }
  | { kind: 'destroyed'; army: Army; unit: UnitId }
  | { kind: 'pass'; army: Army }
  | { kind: 'ambush'; army: Army }
  | { kind: 'draw' }
  | { kind: 'victory'; army: Army; reason: WinReason };

export interface BoardState {
  scenario: ScenarioId;
  seed: number;
  rows: number;
  cols: number;
  rng: number;
  nextUid: number;
  cells: BoardCell[];
  squads: Record<Army, BoardUnit[]>;
  deployed: Record<Army, boolean>;
  turn: Army;
  round: number;
  phase: BoardPhase;
  winner: Army | null;
  winReason: WinReason | null;
  pending: BoardPending | null;
  log: BoardLogEntry[];
  shots: number;
  hits: number;
  terrainDeck: TerrainKind[];
  terrainHands: Record<Army, TerrainKind[]>;
  terrainDrawn: Record<Army, boolean>;
  turnCount: number;
  lastShot: LastShot | null;
  variants: BoardVariants;
}

export interface FiringHand {
  missRange: number;
  missArmor: number;
  hit: number;
  total: number;
}

export interface BoardActions {
  moveQuadrants: number[];
  exploreQuadrants: number[];
  searchTargets: number[];
}

export interface SquadValidation {
  ok: boolean;
  reason: 'empty' | 'maxUnits' | 'points' | 'roster' | null;
}

export function otherArmy(army: Army): Army {
  return army === 'us' ? 'de' : 'us';
}

function rand(state: BoardState): number {
  state.rng = (state.rng + 0x6d2b79f5) | 0;
  let t = state.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function createBoard(options: { seed?: number; scenario?: ScenarioId } = {}): BoardState {
  const scenarioId = options.scenario ?? DEFAULT_SCENARIO;
  const scenario = SCENARIOS[scenarioId];
  const seed = (options.seed ?? 1) >>> 0;
  const cells: BoardCell[] = [];
  for (let row = 0; row < scenario.rows; row += 1) {
    for (let col = 0; col < scenario.cols; col += 1) {
      cells.push({
        index: row * scenario.cols + col,
        row,
        col,
        owner: row < scenario.rows / 2 ? 'de' : 'us',
        unit: null,
        terrain: null,
        searched: false,
      });
    }
  }
  // Great Battle (odd rows): the middle row is split between the two armies.
  if (scenario.rows % 2 === 1) {
    const middle = Math.floor(scenario.rows / 2);
    for (let col = 0; col < scenario.cols; col += 1) {
      const cell = cells[middle * scenario.cols + col];
      if (cell) cell.owner = col < scenario.cols / 2 ? 'de' : 'us';
    }
  }
  return {
    scenario: scenarioId,
    seed,
    rows: scenario.rows,
    cols: scenario.cols,
    rng: seed,
    nextUid: 1,
    cells,
    squads: { us: [], de: [] },
    deployed: { us: false, de: false },
    turn: 'us',
    round: 1,
    phase: 'squad',
    winner: null,
    winReason: null,
    pending: null,
    log: [],
    shots: 0,
    hits: 0,
    terrainDeck: [...TERRAIN_DECK],
    terrainHands: { us: [], de: [] },
    terrainDrawn: { us: false, de: false },
    turnCount: 0,
    lastShot: null,
    variants: { ambush: false },
  };
}

export function cellAt(state: BoardState, index: number): BoardCell {
  const cell = state.cells[index];
  if (!cell) throw new Error(`Cella fuori dal campo: ${index}`);
  return cell;
}

export function rangeBetween(a: BoardCell, b: BoardCell): number {
  return Math.max(Math.abs(a.row - b.row), Math.abs(a.col - b.col));
}

export function deploymentRow(state: BoardState, army: Army): number {
  return army === 'us' ? state.rows - 1 : 0;
}

export function quadrantCount(state: BoardState): number {
  return (state.rows - 1) * (state.cols - 1);
}

/**
 * Any 2x2 group of cards is a quadrant (the rulebook says "any quadrant, group of
 * 2x2 cards"), so quadrants overlap: a 6x4 field has 5x3 = 15 of them.
 */
export function quadrantCells(state: BoardState, quadrant: number): number[] {
  const perRow = state.cols - 1;
  const anchorRow = Math.floor(quadrant / perRow);
  const anchorCol = quadrant % perRow;
  const top = anchorRow * state.cols + anchorCol;
  return [top, top + 1, top + state.cols, top + state.cols + 1];
}

/** Quadrant anchored exactly on this cell (clamped inside the field). */
export function quadrantAt(state: BoardState, index: number): number {
  const cell = cellAt(state, index);
  const row = Math.min(cell.row, state.rows - 2);
  const col = Math.min(cell.col, state.cols - 2);
  return row * (state.cols - 1) + col;
}

/** Every quadrant that contains the cell. */
export function quadrantsContaining(state: BoardState, index: number): number[] {
  const cell = cellAt(state, index);
  const result: number[] = [];
  for (let row = Math.max(0, cell.row - 1); row <= Math.min(cell.row, state.rows - 2); row += 1) {
    for (let col = Math.max(0, cell.col - 1); col <= Math.min(cell.col, state.cols - 2); col += 1) {
      result.push(row * (state.cols - 1) + col);
    }
  }
  return result;
}

export function rosterCount(army: Army, id: UnitId): number {
  let count = 0;
  for (const entry of UNIT_ROSTER[army]) if (entry === id) count += 1;
  return count;
}

export function squadPoints(unitIds: readonly UnitId[]): number {
  let points = 0;
  for (const id of unitIds) points += UNIT_SPECS[id].points;
  return points;
}

export function validateSquad(state: BoardState, army: Army, unitIds: readonly UnitId[]): SquadValidation {
  if (unitIds.length === 0) return { ok: false, reason: 'empty' };
  const scenario = SCENARIOS[state.scenario];
  if (unitIds.length > scenario.maxUnits) return { ok: false, reason: 'maxUnits' };
  const counts = new Map<UnitId, number>();
  for (const id of unitIds) {
    if (UNIT_SPECS[id].army !== army) return { ok: false, reason: 'roster' };
    const used = (counts.get(id) ?? 0) + 1;
    if (used > rosterCount(army, id)) return { ok: false, reason: 'roster' };
    counts.set(id, used);
  }
  if (squadPoints(unitIds) > scenario.points) return { ok: false, reason: 'points' };
  return { ok: true, reason: null };
}

export function setSquad(state: BoardState, army: Army, unitIds: readonly UnitId[]): SquadValidation {
  if (state.phase !== 'squad' || state.deployed[army]) return { ok: false, reason: null };
  const validation = validateSquad(state, army, unitIds);
  if (!validation.ok) return validation;
  state.squads[army] = unitIds.map(id => ({
    uid: state.nextUid++,
    spec: id,
    army,
    revealed: false,
    blocked: false,
    lastFireRound: null,
    lastTargetCell: null,
    lastTargetUid: null,
    consecutive: 0,
  }));
  state.log.push({ kind: 'squad', army, units: [...unitIds], points: squadPoints(unitIds) });
  if (state.squads.us.length > 0 && state.squads.de.length > 0 && state.phase === 'squad') state.phase = 'deploy';
  return validation;
}

/** Deterministic legal squad used by the computer opponent and by the tests. */
export function autoSquad(state: BoardState, army: Army): UnitId[] {
  const scenario = SCENARIOS[state.scenario];
  const roster = UNIT_ROSTER[army];
  const offset = (state.seed + (army === 'de' ? 5 : 0)) % roster.length;
  const picked: UnitId[] = [];
  let points = 0;
  for (let i = 0; i < roster.length; i += 1) {
    if (picked.length >= scenario.maxUnits) break;
    const id = roster[(offset + i) % roster.length];
    if (!id) continue;
    const spec = UNIT_SPECS[id];
    if (points + spec.points > scenario.points) continue;
    picked.push(id);
    points += spec.points;
  }
  return picked;
}

export function deploySquad(state: BoardState, army: Army, placements: readonly number[]): void {
  if (state.phase === 'playing' || state.phase === 'over') throw new Error('Schieramento già concluso');
  const squad = state.squads[army];
  if (squad.length === 0) throw new Error(`Nessuna squadriglia per ${army}`);
  if (state.deployed[army]) throw new Error(`Squadriglia ${army} già schierata`);
  const row = deploymentRow(state, army);
  if (placements.length !== squad.length) throw new Error('Schieramento incompleto');
  const seen = new Set<number>();
  placements.forEach((index, i) => {
    const cell = cellAt(state, index);
    if (cell.row !== row) throw new Error('Le unità vanno schierate nella riga di schieramento');
    if (seen.has(index) || cell.unit) throw new Error('Cella di schieramento occupata');
    seen.add(index);
    const unit = squad[i];
    if (!unit) throw new Error('Unità mancante nello schieramento');
    cell.unit = unit;
    cell.searched = false;
  });
  state.deployed[army] = true;
  state.log.push({ kind: 'deploy', army });
  if (state.deployed.us && state.deployed.de) {
    state.phase = 'playing';
    state.log.push({ kind: 'turn', army: state.turn, round: state.round });
  }
}

/** Draws this army's two terrain cards once, from the shared terrain deck. */
export function drawTerrain(state: BoardState, army: Army): TerrainKind[] {
  if (state.terrainDrawn[army]) return state.terrainHands[army];
  state.terrainDrawn[army] = true;
  const hand: TerrainKind[] = [];
  const count = SCENARIOS[state.scenario].terrainCards;
  for (let i = 0; i < count; i += 1) {
    if (state.terrainDeck.length === 0) break;
    const index = Math.floor(rand(state) * state.terrainDeck.length);
    const [card] = state.terrainDeck.splice(index, 1);
    if (card) hand.push(card);
  }
  state.terrainHands[army] = hand;
  return hand;
}

/** Replaces a forest card outside the deployment rows with a drawn terrain card. */
export function placeTerrain(state: BoardState, army: Army, cardIndex: number, cellIndex: number): void {
  if (state.phase === 'playing' || state.phase === 'over') throw new Error('Terreno già schierato');
  const card = state.terrainHands[army][cardIndex];
  if (!card) throw new Error('Carta terreno non disponibile');
  const cell = cellAt(state, cellIndex);
  if (cell.row === deploymentRow(state, army) || cell.row === deploymentRow(state, otherArmy(army))) {
    throw new Error('Il terreno non va nelle righe di schieramento');
  }
  if (cell.terrain) throw new Error('Cella già occupata da terreno');
  if (cell.unit) throw new Error('Cella occupata da un unità');
  cell.terrain = card;
  state.terrainHands[army].splice(cardIndex, 1);
}

export function terrainAt(state: BoardState, index: number): TerrainKind | null {
  return cellAt(state, index).terrain;
}

export function setAmbush(state: BoardState, enabled: boolean): void {
  state.variants.ambush = enabled;
}

export function isHighGround(cell: BoardCell): boolean {
  return cell.terrain !== null && TERRAIN_SPECS[cell.terrain].highGround;
}

export function isPassable(cell: BoardCell): boolean {
  return cell.terrain === null || TERRAIN_SPECS[cell.terrain].passable;
}

/**
 * Straight-line line of sight between two cards: high ground in between blocks it.
 * Range is at most 2 here; the midpoint is sampled and both cells it may cross are
 * checked (a line on a cell border is treated conservatively).
 */
export function hasLineOfSight(state: BoardState, fromIndex: number, toIndex: number): boolean {
  const from = cellAt(state, fromIndex);
  const to = cellAt(state, toIndex);
  const midRow = (from.row + to.row) / 2;
  const midCol = (from.col + to.col) / 2;
  const rows = new Set([Math.floor(midRow), Math.ceil(midRow)]);
  const cols = new Set([Math.floor(midCol), Math.ceil(midCol)]);
  for (const row of rows) {
    for (const col of cols) {
      if (row === from.row && col === from.col) continue;
      if (row === to.row && col === to.col) continue;
      if (row < 0 || col < 0 || row >= state.rows || col >= state.cols) continue;
      if (isHighGround(cellAt(state, row * state.cols + col))) return false;
    }
  }
  return true;
}

export function availableActions(state: BoardState, army: Army): BoardActions {
  const actions: BoardActions = { moveQuadrants: [], exploreQuadrants: [], searchTargets: [] };
  if (state.phase !== 'playing' || state.turn !== army || state.pending) return actions;
  const enemy = otherArmy(army);
  for (let q = 0; q < quadrantCount(state); q += 1) {
    const cells = quadrantCells(state, q).map(index => cellAt(state, index));
    const hasEnemyUnit = cells.some(cell => cell.unit && cell.unit.army === enemy);
    if (!hasEnemyUnit && cells.every(cell => cell.owner === army)) actions.moveQuadrants.push(q);
    if (cells.some(cell => cell.owner === army) && cells.some(cell => cell.owner === enemy)) {
      actions.exploreQuadrants.push(q);
    }
  }
  for (const target of state.cells) {
    if (target.owner !== enemy) continue;
    if (hasControlledOrigin(state, target, army)) actions.searchTargets.push(target.index);
  }
  return actions;
}

function hasControlledOrigin(state: BoardState, target: BoardCell, army: Army): boolean {
  for (const origin of state.cells) {
    const controlled = origin.owner === army || origin.unit?.army === army;
    if (!controlled) continue;
    const range = rangeBetween(origin, target);
    if (range >= 1 && range <= 2 && hasLineOfSight(state, origin.index, target.index)) return true;
  }
  return false;
}

function requirePlaying(state: BoardState): void {
  if (state.phase !== 'playing') throw new Error('La partita non è in corso');
}

function requireNoPending(state: BoardState): void {
  if (state.pending) throw new Error('Azione in sospeso: completala prima');
}

export function searchCell(state: BoardState, index: number): void {
  requirePlaying(state);
  requireNoPending(state);
  const army = state.turn;
  if (!availableActions(state, army).searchTargets.includes(index)) throw new Error('Cerca bersaglio: cella non valida');
  const cell = cellAt(state, index);
  if (cell.unit) {
    cell.unit.revealed = true;
    state.log.push({ kind: 'searchFound', army, unit: cell.unit.spec, enemy: cell.unit.army, row: cell.row, col: cell.col });
    state.pending = { kind: 'fire', army, targetIndex: index };
  } else {
    cell.searched = true;
    state.log.push({ kind: 'searchEmpty', army, row: cell.row, col: cell.col });
    endTurn(state);
  }
}

export function exploreQuadrant(state: BoardState, quadrant: number): void {
  requirePlaying(state);
  requireNoPending(state);
  const army = state.turn;
  if (!availableActions(state, army).exploreQuadrants.includes(quadrant)) throw new Error('Esplorazione non valida');
  const enemy = otherArmy(army);
  const indices = quadrantCells(state, quadrant);
  let found = false;
  for (const index of indices) {
    const cell = cellAt(state, index);
    if (cell.owner !== enemy || !cell.unit) continue;
    cell.unit.revealed = true;
    found = true;
    state.log.push({ kind: 'exploreFound', army, unit: cell.unit.spec, enemy: cell.unit.army, row: cell.row, col: cell.col });
  }
  if (found) {
    if (state.variants.ambush) {
      let revealed = false;
      for (const index of indices) {
        const cell = cellAt(state, index);
        if (cell.unit?.army === army && !cell.unit.revealed) {
          cell.unit.revealed = true;
          revealed = true;
        }
      }
      if (revealed) state.log.push({ kind: 'ambush', army });
    }
    endTurn(state);
    return;
  }
  for (const index of indices) {
    const cell = cellAt(state, index);
    cell.owner = army;
    cell.searched = false;
  }
  state.log.push({ kind: 'exploreGained', army, quadrant });
  state.pending = { kind: 'move', army, quadrant, afterExplore: true };
}

export function startMove(state: BoardState, quadrant: number): void {
  requirePlaying(state);
  requireNoPending(state);
  const army = state.turn;
  if (!availableActions(state, army).moveQuadrants.includes(quadrant)) throw new Error('Movimento non valido');
  state.pending = { kind: 'move', army, quadrant, afterExplore: false };
}

export function applyMove(state: BoardState, assignment: readonly number[]): void {
  const pending = state.pending;
  if (!pending || pending.kind !== 'move') throw new Error('Nessun movimento in corso');
  const army = pending.army;
  const indices = quadrantCells(state, pending.quadrant);
  if (assignment.length !== indices.length) throw new Error('Movimento: assegnazione incompleta');
  const allowed = new Set(indices);
  const used = new Set<number>();
  for (const source of assignment) {
    if (!allowed.has(source) || used.has(source)) throw new Error('Movimento: assegnazione non valida');
    used.add(source);
  }
  indices.forEach((cellIndex, slot) => {
    const unit = cellAt(state, cellIndex).unit;
    const source = assignment[slot];
    if (source === undefined) throw new Error('Movimento: assegnazione incompleta');
    if (!isPassable(cellAt(state, cellIndex)) && source !== cellIndex) throw new Error('Il terreno non è calpestabile');
    if (!isPassable(cellAt(state, source)) && source !== cellIndex) throw new Error('Il terreno non è calpestabile');
    if (unit?.blocked && source !== cellIndex) throw new Error('Un carro pesante bloccato non può muoversi');
    const sourceUnit = cellAt(state, source).unit;
    if (sourceUnit?.blocked && source !== cellIndex) throw new Error('Un carro pesante bloccato non può essere spostato');
  });
  const next = indices.map((_, slot) => {
    const source = assignment[slot];
    return source === undefined ? null : cellAt(state, source).unit;
  });
  indices.forEach((cellIndex, slot) => {
    const cell = cellAt(state, cellIndex);
    const unit = next[slot] ?? null;
    cell.unit = unit;
    cell.searched = false;
    if (!unit || unit.army !== army) return;
    if (cell.terrain !== null) {
      // A unit on a terrain card cannot hide and takes control of the area.
      unit.revealed = true;
      cell.owner = army;
      return;
    }
    if (unit.blocked) return;
    unit.revealed = false;
    unit.lastTargetCell = null;
    unit.lastTargetUid = null;
    unit.consecutive = 0;
  });
  state.log.push({ kind: 'move', army, quadrant: pending.quadrant });
  state.pending = null;
  const light = indices
    .map(index => cellAt(state, index))
    .find(
      cell =>
        cell.unit?.army === army &&
        !cell.unit.blocked &&
        UNIT_SPECS[cell.unit.spec].kind === 'light' &&
        lightTargets(state, cell.index).length > 0,
    );
  if (!pending.afterExplore && light) {
    state.pending = { kind: 'light', army, quadrant: pending.quadrant, lightIndex: light.index };
    return;
  }
  endTurn(state);
}

/** Enemy cards a light tank could search from its cell (range and line of sight). */
export function lightTargets(state: BoardState, lightIndex: number): number[] {
  const lightCell = cellAt(state, lightIndex);
  const army = lightCell.unit?.army;
  if (!army) return [];
  const enemy = otherArmy(army);
  const targets: number[] = [];
  for (const cell of state.cells) {
    if (cell.owner !== enemy) continue;
    const range = rangeBetween(lightCell, cell);
    if (range < 1 || range > 2) continue;
    if (!hasLineOfSight(state, lightIndex, cell.index)) continue;
    targets.push(cell.index);
  }
  return targets;
}

/** Light tanks may search and fire after moving, in the same turn. */
export function lightSearch(state: BoardState, targetIndex: number): void {
  const pending = state.pending;
  if (!pending || pending.kind !== 'light') throw new Error('Nessun attacco di carro leggero in corso');
  if (!lightTargets(state, pending.lightIndex).includes(targetIndex)) throw new Error('Bersaglio non valido per il carro leggero');
  const army = pending.army;
  const target = cellAt(state, targetIndex);
  if (target.unit) {
    target.unit.revealed = true;
    state.log.push({ kind: 'searchFound', army, unit: target.unit.spec, enemy: target.unit.army, row: target.row, col: target.col });
    state.pending = { kind: 'fire', army, targetIndex, requiredAttacker: pending.lightIndex };
  } else {
    target.searched = true;
    state.log.push({ kind: 'searchEmpty', army, row: target.row, col: target.col });
    endTurn(state);
  }
}

export function skipLight(state: BoardState): void {
  const pending = state.pending;
  if (!pending || pending.kind !== 'light') throw new Error('Nessun attacco di carro leggero in corso');
  endTurn(state);
}

export function declineMove(state: BoardState): void {
  const pending = state.pending;
  if (!pending || pending.kind !== 'move') throw new Error('Nessun movimento in corso');
  state.pending = null;
  if (pending.afterExplore) endTurn(state);
}

export function declineFire(state: BoardState): void {
  const pending = state.pending;
  if (!pending || pending.kind !== 'fire') throw new Error('Nessun bersaglio in sospeso');
  state.pending = null;
  endTurn(state);
}

export function passTurn(state: BoardState): void {
  requirePlaying(state);
  requireNoPending(state);
  state.log.push({ kind: 'pass', army: state.turn });
  endTurn(state);
}

function correctionFor(attacker: BoardUnit, targetCell: BoardCell): number {
  if (attacker.lastTargetUid === null || attacker.lastTargetCell === null) return 0;
  if (attacker.lastTargetUid !== targetCell.unit?.uid) return 0;
  if (attacker.lastTargetCell !== targetCell.index) return 0;
  return Math.min(2, attacker.consecutive);
}

export function firingHand(state: BoardState, attackerIndex: number, targetIndex: number): FiringHand {
  const attackerCell = cellAt(state, attackerIndex);
  const targetCell = cellAt(state, targetIndex);
  const attacker = attackerCell.unit;
  const target = targetCell.unit;
  if (!attacker || !target) throw new Error('Mano di tiro senza unità');
  const attackerSpec = UNIT_SPECS[attacker.spec];
  const targetSpec = UNIT_SPECS[target.spec];
  const range = rangeBetween(attackerCell, targetCell);
  let baseRange = range;
  const attackerHigh = isHighGround(attackerCell);
  const targetHigh = isHighGround(targetCell);
  if (attackerHigh && !targetHigh) baseRange = 1;
  else if (!attackerHigh && targetHigh) baseRange += 2;
  if (targetSpec.special === 'stug' && range === 2) baseRange += 1;
  const missRange = Math.max(0, baseRange - correctionFor(attacker, targetCell));
  let missArmor = targetSpec.armor;
  if (targetSpec.special === 'openTurret' && range === 1 && attackerHigh && !targetHigh) {
    missArmor = Math.max(0, missArmor - 1);
  }
  missArmor = Math.max(0, missArmor - attackBonus(state, attackerCell, targetCell));
  const hit = attackerSpec.firepower;
  return { missRange, missArmor, hit, total: missRange + missArmor + hit };
}

function collinearBetween(a: BoardCell, middle: BoardCell, b: BoardCell): boolean {
  const collinear = (b.row - a.row) * (middle.col - a.col) === (b.col - a.col) * (middle.row - a.row);
  const within =
    middle.row >= Math.min(a.row, b.row) &&
    middle.row <= Math.max(a.row, b.row) &&
    middle.col >= Math.min(a.col, b.col) &&
    middle.col <= Math.max(a.col, b.col);
  return collinear && within && middle.index !== a.index && middle.index !== b.index;
}

/** Flank attack (-1 armour miss) or rear attack (-2) from the enemy's previous shot. */
export function attackBonus(state: BoardState, attackerCell: BoardCell, targetCell: BoardCell): number {
  const shot = state.lastShot;
  if (!shot) return 0;
  if (shot.turnIndex !== state.turnCount - 1) return 0;
  if (shot.army === attackerCell.unit?.army) return 0;
  if (shot.attackerUid !== targetCell.unit?.uid) return 0;
  const friendly = cellAt(state, shot.targetCell);
  if (rangeBetween(attackerCell, friendly) <= 1) return 0;
  return collinearBetween(attackerCell, targetCell, friendly) ? 2 : 1;
}

export function hitChance(hand: FiringHand): number {
  return hand.total === 0 ? 0 : hand.hit / hand.total;
}

function drawFiringCard(state: BoardState, hand: FiringHand): FiringCard {
  const roll = Math.floor(rand(state) * hand.total);
  if (roll < hand.hit) return 'hit';
  if (roll < hand.hit + hand.missRange) return 'missRange';
  return 'missArmor';
}

function destroyUnit(state: BoardState, cell: BoardCell): void {
  const unit = cell.unit;
  if (!unit) return;
  cell.unit = null;
  cell.owner = unit.army;
  cell.searched = false;
  state.squads[unit.army] = state.squads[unit.army].filter(candidate => candidate.uid !== unit.uid);
  state.log.push({ kind: 'destroyed', army: unit.army, unit: unit.spec });
}

export function canFireAt(state: BoardState, attackerIndex: number, targetIndex: number): boolean {
  const attackerCell = cellAt(state, attackerIndex);
  const targetCell = cellAt(state, targetIndex);
  const attacker = attackerCell.unit;
  const target = targetCell.unit;
  if (!attacker || !target || attacker.army === target.army) return false;
  const range = rangeBetween(attackerCell, targetCell);
  if (range < 1 || range > 2) return false;
  if (!hasLineOfSight(state, attackerIndex, targetIndex)) return false;
  const attackerSpec = UNIT_SPECS[attacker.spec];
  // StuG III: no rotating turret, after firing it may only fire at the same card or adjacent ones.
  if (attackerSpec.special === 'stug' && attacker.lastTargetCell !== null && attacker.lastFireRound === state.round - 1) {
    const previous = cellAt(state, attacker.lastTargetCell);
    if (rangeBetween(previous, targetCell) > 1) return false;
  }
  return !(UNIT_SPECS[target.spec].armor > attackerSpec.firepower && range > 1);
}

export function fireAt(state: BoardState, attackerIndex: number): void {
  const pending = state.pending;
  if (!pending || pending.kind !== 'fire') throw new Error('Nessun bersaglio da attaccare');
  const army = pending.army;
  if (state.turn !== army) throw new Error('Non è il turno di questa armata');
  const targetCell = cellAt(state, pending.targetIndex);
  const target = targetCell.unit;
  if (!target || target.army === army) throw new Error('Bersaglio non valido');
  const attackerCell = cellAt(state, attackerIndex);
  const attacker = attackerCell.unit;
  if (!attacker || attacker.army !== army) throw new Error('Attaccante non valido');
  if (pending.requiredAttacker !== undefined && attackerIndex !== pending.requiredAttacker) {
    throw new Error('Solo il carro leggero che ha cercato il bersaglio può sparare');
  }
  if (!canFireAt(state, attackerIndex, pending.targetIndex)) throw new Error('Tiro non consentito (gittata o corazza superiore)');
  const attackerSpec = UNIT_SPECS[attacker.spec];
  const range = rangeBetween(attackerCell, targetCell);
  const hand = firingHand(state, attackerIndex, pending.targetIndex);
  const drawn = drawFiringCard(state, hand);
  const hit = drawn === 'hit';
  const rawPrevious =
    attacker.lastTargetUid === target.uid && attacker.lastTargetCell === targetCell.index ? attacker.consecutive : 0;
  attacker.revealed = true;
  attacker.lastTargetCell = targetCell.index;
  attacker.lastTargetUid = target.uid;
  attacker.consecutive = rawPrevious + 1;
  attacker.lastFireRound = state.round;
  if (attackerSpec.kind === 'heavy') attacker.blocked = true;
  state.shots += 1;
  state.lastShot = {
    army,
    turnIndex: state.turnCount,
    attackerUid: attacker.uid,
    attackerCell: attackerIndex,
    targetUid: target.uid,
    targetCell: targetCell.index,
  };
  state.log.push({
    kind: 'fire',
    army,
    attacker: attacker.spec,
    target: target.spec,
    range,
    hand,
    drawn,
    hit,
    row: targetCell.row,
    col: targetCell.col,
  });
  if (hit) {
    state.hits += 1;
    destroyUnit(state, targetCell);
  }
  state.pending = null;
  endTurn(state);
}

function endTurn(state: BoardState): void {
  const army = state.turn;
  for (const unit of state.squads[army]) {
    if (unit.blocked && unit.lastFireRound !== state.round) unit.blocked = false;
  }
  state.pending = null;
  state.turn = otherArmy(army);
  state.turnCount += 1;
  if (state.turn === 'us') state.round += 1;
  checkVictory(state);
  if (state.phase === 'playing' && state.round > ROUND_LIMIT) {
    finishDraw(state);
    return;
  }
  if (state.phase === 'playing') state.log.push({ kind: 'turn', army: state.turn, round: state.round });
}

function checkVictory(state: BoardState): void {
  if (state.phase !== 'playing') return;
  for (const army of ['us', 'de'] as const) {
    const enemy = otherArmy(army);
    if (state.deployed[enemy] && state.squads[enemy].length === 0) {
      finish(state, army, 'squad');
      return;
    }
    const row = deploymentRow(state, enemy);
    let allControlled = true;
    let hasUnit = false;
    for (let col = 0; col < state.cols; col += 1) {
      const cell = cellAt(state, row * state.cols + col);
      if (cell.owner !== army) allControlled = false;
      if (cell.unit?.army === army) hasUnit = true;
    }
    if (allControlled && hasUnit) {
      finish(state, army, 'supply');
      return;
    }
  }
}

function finish(state: BoardState, army: Army, reason: WinReason): void {
  state.phase = 'over';
  state.winner = army;
  state.winReason = reason;
  state.pending = null;
  state.log.push({ kind: 'victory', army, reason });
}

function finishDraw(state: BoardState): void {
  state.phase = 'over';
  state.winner = null;
  state.winReason = null;
  state.pending = null;
  state.log.push({ kind: 'draw' });
}
