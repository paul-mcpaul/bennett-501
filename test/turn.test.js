// Picking who throws next by tapping their score.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pickTurn, replay } from '../src/engine.js';
import { replayCricket } from '../src/cricket.js';

const config = { start: 301, doubleOut: true, legsToWin: 3, players: ['A', 'B', 'C'] };
const x01 = (visits) => replay({ config, visits });
const pick = (visits, turn) => pickTurn(visits, turn, (v) => x01(v).turn);
const T = (total) => ({ total });

test('the picked player throws next, and play carries on from them', () => {
  const visits = [...pick([T(60)], 2), T(100)];
  assert.deepEqual(x01(visits).players.map((p) => p.left), [241, 301, 201]);
  assert.equal(x01(visits).turn, 0);
});
test('picking adds no darts or score', () => {
  assert.deepEqual(x01(pick([T(60)], 2)).players, x01([T(60)]).players);
});
test('picking again replaces the first pick, and picking the usual player removes it', () => {
  const once = pick([T(60)], 2);
  assert.deepEqual(pick(once, 0), [T(60), { turn: 0 }]);
  assert.deepEqual(pick(once, 1), [T(60)]);
});
test('taking the last step away puts the turn back', () => {
  assert.equal(x01(pick([T(60)], 2).slice(0, -1)).turn, 1);
});
const win = [{ total: 180 }, { total: 0 }, { total: 0 }, { total: 121, dartsUsed: 3 }];
test('starting a leg with someone else moves the next leg on from them', () => {
  assert.equal(x01(win).turn, 1);
  assert.equal(x01([{ turn: 1 }, ...win]).turn, 2);
});
test('a pick mid-leg leaves who starts the next leg alone', () => {
  const visits = [T(180), { turn: 0 }, { total: 121, dartsUsed: 3 }];
  assert.equal(x01(visits).leg, 2); assert.equal(x01(visits).turn, 1);
});
test('works in Cricket too', () => {
  const s = replayCricket({ config: { game: 'cricket', legsToWin: 1, players: ['A', 'B', 'C'] }, visits: [{ turn: 2 }, { darts: [{ m: 3, n: 20 }] }] });
  assert.equal(s.players[2].marks[20], 3); assert.equal(s.turn, 0);
});
