import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SCENARIOS,
  UNIT_ROSTER,
  UNIT_SPECS,
  applyMove,
  autoSquad,
  availableActions,
  canFireAt,
  cellAt,
  createBoard,
  declineMove,
  deploySquad,
  drawTerrain,
  exploreQuadrant,
  fireAt,
  firingHand,
  hasLineOfSight,
  lightSearch,
  passTurn,
  placeTerrain,
  quadrantCells,
  quadrantAt,
  quadrantCount,
  quadrantsContaining,
  searchCell,
  setAmbush,
  setSquad,
  squadPoints,
  startMove,
  validateSquad,
} from '../dist/js/board.js';
import { placeAiTerrain, runAiTurn } from '../dist/js/board-ai.js';

const US_ROW = 5;
const DE_ROW = 0;

function setup(
  squads = { us: ['sherman', 'stuart', 'bazooka'], de: ['panzer4', 'panzer3', 'panzerschreck'] },
  seed = 42,
) {
  const state = createBoard({ seed });
  assert.ok(setSquad(state, 'us', squads.us).ok);
  assert.ok(setSquad(state, 'de', squads.de).ok);
  deploySquad(state, 'us', squads.us.map((_, i) => US_ROW * 4 + i));
  deploySquad(state, 'de', squads.de.map((_, i) => DE_ROW * 4 + i));
  return state;
}

/** Move a deployed unit (with its cell contents) somewhere else on the board. */
function relocate(state, from, to) {
  const unit = cellAt(state, from).unit;
  assert.ok(unit, `no unit at ${from}`);
  assert.equal(cellAt(state, to).unit, null, `cell ${to} must be empty`);
  cellAt(state, from).unit = null;
  cellAt(state, to).unit = unit;
  return to;
}

test('createBoard builds a 6x4 skirmish field with half rows per army', () => {
  const state = createBoard({ seed: 7 });
  assert.equal(state.rows, 6);
  assert.equal(state.cols, 4);
  assert.equal(state.cells.length, 24);
  assert.equal(state.phase, 'squad');
  assert.equal(state.turn, 'us');
  assert.equal(state.round, 1);
  for (const cell of state.cells) {
    assert.equal(cell.owner, cell.row < 3 ? 'de' : 'us');
    assert.equal(cell.unit, null);
  }
  assert.deepEqual(availableActions(state, 'us'), {
    moveQuadrants: [],
    exploreQuadrants: [],
    searchTargets: [],
  });
});

test('quadrants are any overlapping 2x2 group', () => {
  const state = createBoard({ seed: 1 });
  assert.equal(quadrantCount(state), (6 - 1) * (4 - 1));
  assert.deepEqual(quadrantCells(state, 0), [0, 1, 4, 5]);
  assert.deepEqual(quadrantCells(state, 4), [5, 6, 9, 10]);
  assert.deepEqual(quadrantCells(state, 12), [16, 17, 20, 21]);
  assert.equal(quadrantAt(state, 0), 0);
  assert.equal(quadrantAt(state, 5), 4);
  assert.equal(quadrantAt(state, 21), 13);
  assert.deepEqual(quadrantsContaining(state, 5), [0, 1, 3, 4]);
  assert.equal(quadrantsContaining(state, 0).length, 1);
});

test('squad validation enforces roster, points and unit cap', () => {
  const state = createBoard({ seed: 2 });
  assert.equal(validateSquad(state, 'us', []).reason, 'empty');
  assert.equal(validateSquad(state, 'us', ['sherman', 'sherman', 'sherman']).reason, 'roster');
  assert.equal(validateSquad(state, 'us', ['tiger']).reason, 'roster');
  assert.equal(validateSquad(state, 'us', ['pershing', 'jumbo']).reason, 'points');
  assert.equal(validateSquad(state, 'us', ['sherman', 'stuart', 'bazooka', 'hellcat', 'atgun']).reason, 'maxUnits');
  const legal = ['sherman', 'stuart', 'bazooka', 'hellcat'];
  assert.ok(validateSquad(state, 'us', legal).ok);
  assert.equal(squadPoints(legal), 12);
  assert.ok(setSquad(state, 'us', legal).ok);
  assert.equal(state.squads.us.length, 4);
  assert.equal(state.phase, 'squad', 'a single squad keeps the setup phase open');
});

test('autoSquad always returns a legal squad for both armies', () => {
  for (const seed of [1, 2, 3, 8, 21]) {
    const state = createBoard({ seed });
    for (const army of ['us', 'de']) {
      const ids = autoSquad(state, army);
      assert.ok(ids.length >= 1 && ids.length <= 4);
      assert.ok(validateSquad(state, army, ids).ok, `${army} seed ${seed}: ${ids.join(',')}`);
    }
  }
});

test('deploying both squads starts the battle with the Americans', () => {
  const state = setup();
  assert.equal(state.phase, 'playing');
  assert.equal(state.turn, 'us');
  assert.equal(cellAt(state, 20).unit?.army, 'us');
  assert.equal(cellAt(state, 0).unit?.army, 'de');
  assert.equal(state.log.at(-1).kind, 'turn');
});

test('movement reshuffles a fully controlled quadrant, hides units and ends the turn', () => {
  const state = setup();
  const quadrant = 12;
  const cells = quadrantCells(state, quadrant);
  const unitCell = cells.find(index => cellAt(state, index).unit);
  assert.ok(unitCell !== undefined);
  const unit = cellAt(state, unitCell).unit;
  assert.ok(unit);
  unit.revealed = true;
  const originalSpec = unit.spec;
  startMove(state, quadrant);
  assert.equal(state.pending?.kind, 'move');
  const assignment = [cells[1], cells[2], cells[3], cells[0]];
  const destinationSlot = assignment.indexOf(unitCell);
  assert.notEqual(destinationSlot, cells.indexOf(unitCell));
  applyMove(state, assignment);
  assert.equal(cellAt(state, cells[destinationSlot]).unit?.spec, originalSpec);
  assert.equal(cellAt(state, cells[destinationSlot]).unit?.revealed, false);
  assert.equal(state.turn, 'de');
});

test('movement rejects quadrants you do not control', () => {
  const state = setup();
  assert.throws(() => startMove(state, 0), /Movimento non valido/);
});

test('a blocked heavy tank cannot be moved but the rest of the quadrant can', () => {
  const state = setup();
  const quadrant = 12;
  const cells = quadrantCells(state, quadrant);
  const unitCell = cells.find(index => cellAt(state, index).unit);
  assert.ok(unitCell !== undefined);
  cellAt(state, unitCell).unit.blocked = true;
  cellAt(state, unitCell).unit.lastFireRound = state.round;
  startMove(state, quadrant);
  assert.throws(() => applyMove(state, [...cells].reverse()), /pesante/);
  applyMove(state, cells);
  assert.equal(cellAt(state, unitCell).unit?.blocked, true);
});

test('a heavy block clears on the first turn it does not fire', () => {
  const state = setup();
  const unit = state.squads.us[0];
  assert.ok(unit);
  unit.blocked = true;
  unit.lastFireRound = 1;
  passTurn(state); // US -> DE
  passTurn(state); // DE -> US, round 2
  assert.equal(unit.blocked, true, 'still blocked at the start of the next turn');
  passTurn(state); // US -> DE, no fire: block clears at the end of the US turn
  assert.equal(unit.blocked, false);
});

test('exploring an empty quadrant captures it and offers an optional move', () => {
  const state = setup();
  const quadrant = 6; // rows 2-3: German above, American below
  exploreQuadrant(state, quadrant);
  assert.ok(quadrantCells(state, quadrant).every(index => cellAt(state, index).owner === 'us'));
  assert.equal(state.pending?.kind, 'move');
  assert.equal(state.turn, 'us');
  declineMove(state);
  assert.equal(state.turn, 'de');
});

test('exploring a quadrant with a hidden enemy reveals it and ends the action', () => {
  const state = setup();
  const quadrant = 6;
  const enemyCell = quadrantCells(state, quadrant).find(index => cellAt(state, index).owner === 'de');
  assert.ok(enemyCell !== undefined);
  const enemy = state.squads.de[0];
  assert.ok(enemy);
  cellAt(state, enemyCell).unit = enemy;
  exploreQuadrant(state, quadrant);
  assert.equal(cellAt(state, enemyCell).unit?.revealed, true);
  assert.equal(cellAt(state, enemyCell).owner, 'de');
  assert.equal(state.turn, 'de');
});

test('searching an empty card ends the turn; finding a unit opens a firing chance', () => {
  const emptyState = setup();
  searchCell(emptyState, 4); // German row 1 card, no unit, in range 2 of row 3
  assert.equal(emptyState.turn, 'de');
  assert.equal(emptyState.log.at(-2).kind, 'searchEmpty');

  const foundState = setup();
  relocate(foundState, 0, 8); // row 2: in range 1 of the American row 3
  searchCell(foundState, 8);
  assert.equal(foundState.pending?.kind, 'fire');
  assert.equal(cellAt(foundState, 8).unit?.revealed, true);
  assert.equal(foundState.turn, 'us');
});

test('firing hand adds range, target armour and attacker firepower', () => {
  const state = setup({ us: ['sherman'], de: ['panzer4'] }, 5);
  const usCell = relocate(state, 20, 13); // row 3, col 1
  const deCell = relocate(state, 0, 9); // row 2, col 1: adjacent
  searchCell(state, deCell);
  const hand = firingHand(state, usCell, deCell);
  assert.deepEqual(hand, { missRange: 1, missArmor: 2, hit: 2, total: 5 });
});

test('superior armour can only be attacked from range 1', () => {
  const state = setup({ us: ['stuart'], de: ['tiger'] }, 6);
  const usCell = relocate(state, 20, 13);
  const deCell = relocate(state, 0, 9);
  assert.equal(canFireAt(state, usCell, deCell), true, 'adjacent is allowed');
  relocate(state, usCell, 17); // row 4: range 2 from row 2
  assert.equal(canFireAt(state, 13, deCell), false, 'Tiger armour 3 beats Stuart firepower 1 at range 2');
});

test('StuG low profile adds one range miss card at range 2', () => {
  const state = setup({ us: ['sherman'], de: ['stug3'] }, 7);
  const usCell = relocate(state, 20, 13);
  const deCell = relocate(state, 0, 9);
  const adjacent = firingHand(state, usCell, deCell);
  assert.equal(adjacent.missRange, 1);
  relocate(state, usCell, 17); // range 2
  const far = firingHand(state, 17, deCell);
  assert.equal(far.missRange, 3, '2 for range + 1 for low profile');
});

test('firing correction removes range miss cards on consecutive attacks', () => {
  const state = setup({ us: ['sherman'], de: ['panzer4'] }, 8);
  const usCell = relocate(state, 20, 13);
  const deCell = relocate(state, 0, 9);
  const attacker = cellAt(state, usCell).unit;
  const target = cellAt(state, deCell).unit;
  assert.ok(attacker && target);
  attacker.lastTargetCell = deCell;
  attacker.lastTargetUid = target.uid;
  attacker.consecutive = 1;
  assert.equal(firingHand(state, usCell, deCell).missRange, 0, 'range 1 minus 1 correction');
  attacker.consecutive = 2;
  assert.equal(firingHand(state, usCell, deCell).missRange, 0, 'never below zero');
});

test('a shot draws from the hand composition and ends the turn', () => {
  const state = setup({ us: ['sherman'], de: ['panzer4'] }, 9);
  const usCell = relocate(state, 20, 13);
  const deCell = relocate(state, 0, 9);
  searchCell(state, deCell);
  fireAt(state, usCell);
  assert.equal(state.shots, 1);
  const entry = state.log.find(last => last.kind === 'fire');
  assert.ok(entry);
  assert.equal(entry.hand.total, 5);
  assert.ok(['hit', 'missRange', 'missArmor'].includes(entry.drawn));
  assert.equal(state.turn, 'de');
});

test('attacks resolve the squad victory when the last enemy unit is destroyed', () => {
  const state = setup({ us: ['pershing'], de: ['panzer2'] }, 11);
  const usCell = relocate(state, 20, 13);
  const deCell = relocate(state, 0, 9);
  let guard = 0;
  while (state.phase === 'playing' && guard < 40) {
    if (state.turn === 'us') {
      if (state.pending?.kind === 'fire') fireAt(state, usCell);
      else searchCell(state, deCell);
    } else {
      passTurn(state);
    }
    guard += 1;
  }
  assert.equal(state.phase, 'over');
  assert.equal(state.winner, 'us');
  assert.equal(state.winReason, 'squad');
  assert.equal(state.squads.de.length, 0);
});

test('controlling the enemy deployment row with a unit cuts the supply line', () => {
  const state = setup();
  for (let col = 0; col < 4; col += 1) cellAt(state, col).owner = 'us';
  const unit = state.squads.us[0];
  assert.ok(unit);
  cellAt(state, 0).unit = unit;
  passTurn(state);
  assert.equal(state.phase, 'over');
  assert.equal(state.winner, 'us');
  assert.equal(state.winReason, 'supply');
});

test('AI versus AI finishes every seeded battle and stays deterministic', () => {
  const play = seed => {
    const state = createBoard({ seed });
    setSquad(state, 'us', autoSquad(state, 'us'));
    setSquad(state, 'de', autoSquad(state, 'de'));
    deploySquad(state, 'us', state.squads.us.map((_, i) => US_ROW * 4 + i));
    deploySquad(state, 'de', state.squads.de.map((_, i) => DE_ROW * 4 + i));
    let guard = 0;
    while (state.phase === 'playing' && guard < 400) {
      runAiTurn(state);
      guard += 1;
    }
    assert.equal(state.phase, 'over', `seed ${seed} should finish (guard ${guard})`);
    assert.ok(state.winner === 'us' || state.winner === 'de' || state.winner === null);
    return JSON.stringify(state);
  };
  for (const seed of [1, 7, 42, 99, 2024]) {
    const first = play(seed);
    assert.equal(first, play(seed), `seed ${seed} must replay identically`);
  }
});

test('terrain cards are drawn once per army from the shared deck', () => {
  const a = createBoard({ seed: 5 });
  const b = createBoard({ seed: 5 });
  const handA = drawTerrain(a, 'us');
  assert.equal(handA.length, SCENARIOS.skirmish.terrainCards);
  assert.deepEqual(handA, drawTerrain(b, 'us'), 'same seed, same draw');
  assert.equal(a.terrainDeck.length, 8 - SCENARIOS.skirmish.terrainCards);
  assert.deepEqual(drawTerrain(a, 'us'), handA, 'no redraw');
  assert.equal(a.terrainDeck.length, 8 - SCENARIOS.skirmish.terrainCards);
  assert.equal(drawTerrain(a, 'de').length, SCENARIOS.skirmish.terrainCards);
  assert.equal(a.terrainDeck.length, 8 - SCENARIOS.skirmish.terrainCards * 2);
  const battle = createBoard({ seed: 5, scenario: 'battle' });
  assert.equal(drawTerrain(battle, 'us').length, 2);
});

test('terrain placement replaces a forest card outside the deployment rows', () => {
  const state = createBoard({ seed: 6 });
  setSquad(state, 'us', ['sherman']);
  const hand = drawTerrain(state, 'us');
  const card = hand[0];
  assert.throws(() => placeTerrain(state, 'us', 0, 0), /schieramento/);
  assert.throws(() => placeTerrain(state, 'us', 0, 20), /schieramento/);
  placeTerrain(state, 'us', 0, 8);
  assert.equal(cellAt(state, 8).terrain, card);
  assert.equal(state.terrainHands.us.length, 0);
  assert.throws(() => placeTerrain(state, 'us', 0, 8), /terreno/);
});

test('high ground blocks line of sight and firing', () => {
  const state = setup({ us: ['sherman'], de: ['panzer4'] }, 7);
  const usCell = relocate(state, 20, 13); // row 3
  const deCell = relocate(state, 0, 5); // row 1, range 2
  assert.equal(hasLineOfSight(state, usCell, deCell), true);
  assert.equal(canFireAt(state, usCell, deCell), true);
  cellAt(state, 9).terrain = 'hill'; // exactly between them
  assert.equal(hasLineOfSight(state, usCell, deCell), false);
  assert.equal(canFireAt(state, usCell, deCell), false);
  assert.equal(hasLineOfSight(state, usCell, 12), true, 'adjacent cards are unaffected');
});

test('high ground changes the firing hand', () => {
  const state = setup({ us: ['sherman'], de: ['panzer4'] }, 8);
  const usCell = relocate(state, 20, 17); // row 4
  const deCell = relocate(state, 0, 9); // row 2, range 2
  assert.equal(firingHand(state, usCell, deCell).missRange, 2);
  cellAt(state, usCell).terrain = 'hill';
  assert.equal(firingHand(state, usCell, deCell).missRange, 1, 'a single range card from high ground');
  cellAt(state, usCell).terrain = null;
  cellAt(state, deCell).terrain = 'mountain';
  assert.equal(firingHand(state, usCell, deCell).missRange, 4, '2 for range + 2 for the target on high ground');
});

test('impassable terrain cannot be entered or moved', () => {
  const state = setup();
  const quadrant = 12;
  const cells = quadrantCells(state, quadrant);
  cellAt(state, cells[0]).terrain = 'lake';
  startMove(state, quadrant);
  const swapped = [cells[1], cells[0], cells[2], cells[3]];
  assert.throws(() => applyMove(state, swapped), /terreno/);
  applyMove(state, cells);
});

test('units can enter passable terrain and stay revealed there', () => {
  const state = setup();
  const quadrant = 12;
  const cells = quadrantCells(state, quadrant);
  cellAt(state, cells[0]).terrain = 'meadow';
  const unitCell = cells.find(index => cellAt(state, index).unit);
  assert.ok(unitCell !== undefined);
  const unit = cellAt(state, unitCell).unit;
  assert.ok(unit);
  const unitSlot = cells.indexOf(unitCell);
  startMove(state, quadrant);
  const assignment = [...cells];
  assignment[0] = unitCell;
  assignment[unitSlot] = cells[0];
  applyMove(state, assignment);
  assert.equal(cellAt(state, cells[0]).unit, unit);
  assert.equal(unit.revealed, true, 'a unit on terrain cannot hide');
  assert.equal(cellAt(state, cells[0]).owner, 'us', 'the unit takes control of the area');

  // On its next turn it can leave the terrain card and hide again.
  passTurn(state);
  startMove(state, quadrant);
  const leave = [...cells];
  leave[0] = cells[1];
  leave[1] = cells[0];
  applyMove(state, leave);
  assert.equal(cellAt(state, cells[1]).unit, unit);
  assert.equal(unit.revealed, false, 'back on a forest card it hides again');
});

test('the AI places its terrain cards on its own half', () => {
  const state = createBoard({ seed: 9 });
  setSquad(state, 'us', ['sherman']);
  setSquad(state, 'de', ['panzer4']);
  drawTerrain(state, 'de');
  placeAiTerrain(state);
  assert.equal(state.terrainHands.de.length, 0);
  const placed = state.cells.filter(cell => cell.terrain);
  assert.equal(placed.length, SCENARIOS.skirmish.terrainCards);
  assert.ok(placed.every(cell => cell.row >= 1 && cell.row <= state.rows / 2 - 1));
});

test('every scenario builds a full field and finishes a simulated battle', () => {
  for (const id of ['skirmish', 'battle', 'greatBattle']) {
    const state = createBoard({ seed: 3, scenario: id });
    const scenario = SCENARIOS[id];
    assert.equal(state.rows, scenario.rows);
    assert.equal(state.cols, scenario.cols);
    assert.equal(state.cells.length, scenario.rows * scenario.cols);
    if (id === 'greatBattle') {
      const middle = Math.floor(scenario.rows / 2);
      const row = state.cells.slice(middle * scenario.cols, (middle + 1) * scenario.cols);
      assert.equal(row.filter(cell => cell.owner === 'de').length, scenario.cols / 2);
      assert.equal(row.filter(cell => cell.owner === 'us').length, scenario.cols / 2);
    }
    setSquad(state, 'us', autoSquad(state, 'us'));
    setSquad(state, 'de', autoSquad(state, 'de'));
    assert.ok(state.squads.us.length <= scenario.maxUnits);
    deploySquad(state, 'us', state.squads.us.map((_, i) => (scenario.rows - 1) * scenario.cols + i));
    deploySquad(state, 'de', state.squads.de.map((_, i) => i));
    assert.equal(state.phase, 'playing');
    let guard = 0;
    while (state.phase === 'playing' && guard < 600) {
      runAiTurn(state);
      guard += 1;
    }
    assert.equal(state.phase, 'over', `${id} should finish`);
  }
});

test('open turrets lose one armour when attacked from a hill at range 1', () => {
  const state = setup({ us: ['hellcat'], de: ['panzer4'] }, 12);
  const usCell = relocate(state, 20, 13);
  const deCell = relocate(state, 0, 9);
  assert.equal(firingHand(state, deCell, usCell).missArmor, 1);
  cellAt(state, deCell).terrain = 'hill';
  assert.equal(firingHand(state, deCell, usCell).missArmor, 0, 'hill attacker removes one armour card');
  cellAt(state, usCell).terrain = 'hill';
  assert.equal(firingHand(state, deCell, usCell).missArmor, 1, 'no reduction when the target is on high ground too');
});

test('StuG III keeps its firing angle after a shot', () => {
  const state = setup({ us: ['sherman', 'stuart', 'bazooka'], de: ['stug3'] }, 13);
  const stugCell = relocate(state, 0, 9);
  const previous = relocate(state, 20, 13);
  const far = relocate(state, 21, 15);
  const near = relocate(state, 22, 14);
  assert.equal(canFireAt(state, stugCell, previous), true);
  const stug = cellAt(state, stugCell).unit;
  assert.ok(stug);
  stug.lastTargetCell = previous;
  stug.lastFireRound = state.round - 1;
  assert.equal(canFireAt(state, stugCell, previous), true, 'same card is always allowed');
  assert.equal(canFireAt(state, stugCell, far), false, 'a card far from the previous target is blocked');
  assert.equal(canFireAt(state, stugCell, near), true, 'a card adjacent to the previous target is allowed');
});

test('flank attack removes one armour miss card', () => {
  const state = setup({ us: ['sherman', 'stuart'], de: ['panzer4'] }, 14);
  const deCell = relocate(state, 0, 9); // row 2, col 1
  const friendly = relocate(state, 20, 13); // row 3, col 1 (adjacent to the German)
  const attacker = relocate(state, 21, 19); // row 4, col 3: not adjacent to friendly
  const plain = firingHand(state, attacker, deCell);
  const deUnit = cellAt(state, deCell).unit;
  const friendlyUnit = cellAt(state, friendly).unit;
  assert.ok(deUnit && friendlyUnit);
  state.turnCount = 5;
  state.lastShot = {
    army: 'de',
    turnIndex: 4,
    attackerUid: deUnit.uid,
    attackerCell: deCell,
    targetUid: friendlyUnit.uid,
    targetCell: friendly,
  };
  const flank = firingHand(state, attacker, deCell);
  assert.equal(plain.missArmor - flank.missArmor, 1);
});

test('rear attack removes two armour miss cards', () => {
  const state = setup({ us: ['sherman', 'stuart'], de: ['panzer4'] }, 15);
  const deCell = relocate(state, 0, 9); // row 2, col 1
  const friendly = relocate(state, 20, 13); // row 3, col 1
  const attacker = relocate(state, 21, 5); // row 1, col 1: aligned, German in between
  const plain = firingHand(state, attacker, deCell);
  const deUnit = cellAt(state, deCell).unit;
  const friendlyUnit = cellAt(state, friendly).unit;
  assert.ok(deUnit && friendlyUnit);
  state.turnCount = 5;
  state.lastShot = {
    army: 'de',
    turnIndex: 4,
    attackerUid: deUnit.uid,
    attackerCell: deCell,
    targetUid: friendlyUnit.uid,
    targetCell: friendly,
  };
  const rear = firingHand(state, attacker, deCell);
  assert.equal(plain.missArmor - rear.missArmor, 2);
});

test('ambushes reveal your own units when exploration finds the enemy', () => {
  const placeInQuadrant = (state, quadrant) => {
    const cells = quadrantCells(state, quadrant);
    const deCell = cells.find(index => cellAt(state, index).owner === 'de' && !cellAt(state, index).unit);
    const usCell = cells.find(index => cellAt(state, index).owner === 'us' && !cellAt(state, index).unit);
    assert.ok(deCell !== undefined && usCell !== undefined);
    const deUnit = state.squads.de[0];
    const usUnit = state.squads.us[0];
    assert.ok(deUnit && usUnit);
    for (const [unit, to] of [
      [deUnit, deCell],
      [usUnit, usCell],
    ]) {
      const from = state.cells.find(cell => cell.unit === unit);
      if (from) from.unit = null;
      cellAt(state, to).unit = unit;
    }
    return { deUnit, usUnit };
  };

  const state = setup();
  setAmbush(state, true);
  const ambushed = placeInQuadrant(state, 6);
  exploreQuadrant(state, 6);
  assert.equal(ambushed.deUnit.revealed, true);
  assert.equal(ambushed.usUnit.revealed, true, 'ambush reveals the explorer units too');
  assert.ok(state.log.some(entry => entry.kind === 'ambush'));

  const control = setup();
  const plain = placeInQuadrant(control, 6);
  exploreQuadrant(control, 6);
  assert.equal(plain.usUnit.revealed, false, 'without the variant only the enemy unit is revealed');
});

test('light tanks can search and fire after moving', () => {
  const state = setup({ us: ['hellcat', 'sherman'], de: ['panzer4'] }, 21);
  const deCell = relocate(state, 0, 8); // row 2, col 0
  const destination = 16; // row 4, col 0: range 2 from the German
  startMove(state, 12);
  applyMove(state, [20, 17, destination, 21]); // Hellcat from 20 to 16
  assert.equal(cellAt(state, destination).unit?.spec, 'hellcat');
  assert.equal(state.pending?.kind, 'light', 'a light tank with targets may attack after moving');
  lightSearch(state, deCell);
  assert.equal(state.pending?.kind, 'fire');
  assert.equal(state.pending.requiredAttacker, destination);
  const sherman = relocate(state, 21, 17);
  assert.throws(() => fireAt(state, sherman), /carro leggero/);
  fireAt(state, destination);
  assert.equal(state.turn, 'de');
});

test('the roster matches the 9 cards per army of the rulebook', () => {
  assert.equal(UNIT_ROSTER.us.length, 9);
  assert.equal(UNIT_ROSTER.de.length, 9);
  for (const id of [...UNIT_ROSTER.us, ...UNIT_ROSTER.de]) {
    const spec = UNIT_SPECS[id];
    assert.ok(spec.armor >= 0 && spec.armor <= 3);
    assert.ok(spec.firepower >= 1 && spec.firepower <= 3);
    assert.ok(spec.points > 0);
  }
});
