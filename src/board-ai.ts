// Heuristic opponent for the Scope Panzer card variant. It only uses information the
// opposing player would have: its own units, revealed enemy units and forest control.
import {
  UNIT_SPECS,
  applyMove,
  availableActions,
  canFireAt,
  cellAt,
  declineFire,
  deploymentRow,
  exploreQuadrant,
  fireAt,
  firingHand,
  hitChance,
  lightSearch,
  lightTargets,
  otherArmy,
  passTurn,
  placeTerrain,
  quadrantCells,
  rangeBetween,
  searchCell,
  skipLight,
  startMove,
  type Army,
  type BoardPending,
  type BoardState,
  type BoardUnit,
} from './board.js';

function bestAttacker(state: BoardState, targetIndex: number): number | null {
  const targetCell = cellAt(state, targetIndex);
  const target = targetCell.unit;
  if (!target) return null;
  const targetSpec = UNIT_SPECS[target.spec];
  let best: { index: number; score: number } | null = null;
  for (const cell of state.cells) {
    const unit = cell.unit;
    if (!unit || unit.army !== state.turn) continue;
    if (!canFireAt(state, cell.index, targetIndex)) continue;
    const hand = firingHand(state, cell.index, targetIndex);
    const score = hitChance(hand) * 100 + targetSpec.points * 0.1 + UNIT_SPECS[unit.spec].firepower * 0.01;
    if (!best || score > best.score) best = { index: cell.index, score };
  }
  return best?.index ?? null;
}

function chooseExplore(state: BoardState, army: Army, quadrants: readonly number[]): number {
  const enemyRow = deploymentRow(state, otherArmy(army));
  let best = quadrants[0] ?? 0;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const quadrant of quadrants) {
    const cells = quadrantCells(state, quadrant).map(index => cellAt(state, index));
    const own = cells.filter(cell => cell.owner === army).length;
    const ownUnit = cells.some(cell => cell.unit?.army === army);
    const anchorRow = cells[0]?.row ?? 0;
    const push = state.rows - Math.abs(anchorRow - enemyRow);
    const score = own * 2 + (ownUnit ? 1 : 0) + push * 1.5 - quadrant * 0.01;
    if (score > bestScore) {
      bestScore = score;
      best = quadrant;
    }
  }
  return best;
}

function chooseSearch(state: BoardState, army: Army, targets: readonly number[]): number {
  const enemy = otherArmy(army);
  const enemyRow = deploymentRow(state, enemy);
  let best = targets[0] ?? 0;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const index of targets) {
    const cell = cellAt(state, index);
    let score = 0;
    if (cell.row === enemyRow) score += 3;
    if (Math.abs(cell.row - enemyRow) === 1) score += 1;
    for (const other of state.cells) {
      if (other.owner !== enemy) continue;
      const range = rangeBetween(cell, other);
      if (range >= 1 && range <= 2) score += 0.3;
    }
    score -= index * 0.001;
    if (score > bestScore) {
      bestScore = score;
      best = index;
    }
  }
  return best;
}

function chooseMove(state: BoardState, army: Army, quadrants: readonly number[]): number | null {
  const enemyRow = deploymentRow(state, otherArmy(army));
  let best: number | null = null;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const quadrant of quadrants) {
    const cells = quadrantCells(state, quadrant).map(index => cellAt(state, index));
    const units = cells.filter(cell => cell.unit?.army === army && !cell.unit.blocked);
    if (units.length === 0) continue;
    const row = cells[0]?.row ?? 0;
    const score = units.length * 10 - Math.abs(row - enemyRow);
    if (score > bestScore) {
      bestScore = score;
      best = quadrant;
    }
  }
  return best;
}

/** A quadrant where one of our units can get closer to the enemy row. */
function chooseAdvance(state: BoardState, army: Army, quadrants: readonly number[]): number | null {
  const enemyRow = deploymentRow(state, otherArmy(army));
  let best: number | null = null;
  let bestGain = 0;
  for (const quadrant of quadrants) {
    const cells = quadrantCells(state, quadrant).map(index => cellAt(state, index));
    const closest = Math.min(...cells.map(cell => Math.abs(cell.row - enemyRow)));
    for (const cell of cells) {
      if (cell.unit?.army !== army || cell.unit.blocked) continue;
      const gain = Math.abs(cell.row - enemyRow) - closest;
      if (gain > bestGain) {
        bestGain = gain;
        best = quadrant;
      }
    }
  }
  return best;
}

function unitScore(unit: BoardUnit | null): number {
  return unit ? UNIT_SPECS[unit.spec].points : 0;
}

/** Permutation that keeps blocked heavies in place and pushes the best units forward. */
export function advanceAssignment(state: BoardState, quadrant: number, army: Army): number[] {
  const indices = quadrantCells(state, quadrant);
  const enemyRow = deploymentRow(state, otherArmy(army));
  // Blocked heavies and terrain cards stay where they are.
  const blocked = indices.map(
    index => Boolean(cellAt(state, index).unit?.blocked) || cellAt(state, index).terrain !== null,
  );
  const freePositions = [0, 1, 2, 3].filter(position => !blocked[position]);
  const items = freePositions.map(position => {
    const source = indices[position] ?? 0;
    return { src: source, unit: cellAt(state, source).unit };
  });
  const targetOrder = [...freePositions].sort((a, b) => {
    const rowA = cellAt(state, indices[a] ?? 0).row;
    const rowB = cellAt(state, indices[b] ?? 0).row;
    return Math.abs(rowA - enemyRow) - Math.abs(rowB - enemyRow);
  });
  const sorted = [...items].sort((a, b) => unitScore(b.unit) - unitScore(a.unit));
  const assignment = new Array<number>(4).fill(-1);
  indices.forEach((cellIndex, position) => {
    if (blocked[position]) assignment[position] = cellIndex;
  });
  targetOrder.forEach((slot, i) => {
    assignment[slot] = sorted[i]?.src ?? indices[slot] ?? 0;
  });
  return assignment;
}

/** Deterministic terrain placement for the computer opponent, spread on its half. */
export function placeAiTerrain(state: BoardState): void {
  let guard = 0;
  while (state.terrainHands.de.length > 0 && guard < 8) {
    guard += 1;
    const candidates = state.cells.filter(
      cell => cell.row >= 1 && cell.row <= state.rows / 2 - 1 && !cell.terrain && !cell.unit,
    );
    if (candidates.length === 0) return;
    const pick = candidates[(state.terrainHands.de.length * 5 + 1) % candidates.length];
    if (!pick) return;
    placeTerrain(state, 'de', 0, pick.index);
  }
}

/** Resolves the optional light-tank attack after a movement. */
function resolveAiLight(state: BoardState): void {
  const pending = state.pending;
  if (!pending || pending.kind !== 'light') return;
  const targets = lightTargets(state, pending.lightIndex);
  if (targets.length === 0) {
    skipLight(state);
    return;
  }
  const target = chooseSearch(state, pending.army, targets);
  lightSearch(state, target);
  const after = state.pending;
  if (after && after.kind === 'fire') {
    const attacker = after.requiredAttacker ?? pending.lightIndex;
    if (canFireAt(state, attacker, target)) fireAt(state, attacker);
    else declineFire(state);
  }
}

/** Plays exactly one action for the army whose turn it is. */
export function runAiTurn(state: BoardState): void {
  if (state.phase !== 'playing') return;
  const pendingNow = (): BoardPending | null => state.pending;
  const pending = pendingNow();
  if (pending?.kind === 'light') {
    resolveAiLight(state);
    return;
  }
  if (pending) return;
  const army = state.turn;
  const enemy = otherArmy(army);
  const actions = availableActions(state, army);

  // 1. Fire at units the opponent has already revealed.
  const known = actions.searchTargets.filter(index => {
    const unit = cellAt(state, index).unit;
    return unit?.army === enemy && unit.revealed;
  });
  let bestKnown: { target: number; attacker: number; score: number } | null = null;
  for (const target of known) {
    const attacker = bestAttacker(state, target);
    if (attacker === null) continue;
    const targetUnit = cellAt(state, target).unit;
    if (!targetUnit) continue;
    const hand = firingHand(state, attacker, target);
    const score = hitChance(hand) * UNIT_SPECS[targetUnit.spec].points;
    if (!bestKnown || score > bestKnown.score) bestKnown = { target, attacker, score };
  }
  if (bestKnown) {
    searchCell(state, bestKnown.target);
    const pending = pendingNow();
    if (pending && pending.kind === 'fire') fireAt(state, bestKnown.attacker);
    return;
  }

  // 2. March a unit towards the enemy row inside a controlled quadrant.
  const advance = chooseAdvance(state, army, actions.moveQuadrants);
  if (advance !== null) {
    startMove(state, advance);
    applyMove(state, advanceAssignment(state, advance, army));
    return;
  }

  // 3. Search a hidden card in range: searching can reveal and fire in one turn.
  const hiddenTargets = actions.searchTargets.filter(index => !cellAt(state, index).unit?.revealed && !cellAt(state, index).searched);
  if (hiddenTargets.length > 0) {
    const target = chooseSearch(state, army, hiddenTargets);
    searchCell(state, target);
    const pending = pendingNow();
    if (pending && pending.kind === 'fire') {
      const attacker = bestAttacker(state, target);
      if (attacker === null) declineFire(state);
      else fireAt(state, attacker);
    }
    return;
  }

  // 4. Explore a mixed quadrant.
  if (actions.exploreQuadrants.length > 0) {
    const quadrant = chooseExplore(state, army, actions.exploreQuadrants);
    exploreQuadrant(state, quadrant);
    const afterExplore = pendingNow();
    if (afterExplore && afterExplore.kind === 'move') {
      applyMove(state, advanceAssignment(state, quadrant, army));
      resolveAiLight(state);
    }
    return;
  }

  // 5. Reorganise a controlled quadrant to advance.
  if (actions.moveQuadrants.length > 0) {
    const quadrant = chooseMove(state, army, actions.moveQuadrants);
    if (quadrant !== null) {
      const assignment = advanceAssignment(state, quadrant, army);
      const cells = quadrantCells(state, quadrant);
      const identity = assignment.every((source, slot) => source === cells[slot]);
      if (!identity) {
        startMove(state, quadrant);
        applyMove(state, assignment);
        resolveAiLight(state);
        return;
      }
    }
  }

  passTurn(state);
}
