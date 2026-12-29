import test from 'node:test';
import assert from 'node:assert/strict';
import { average, checkout, dartLabel, dartValue, isPossibleTotal, replay, scoreVisit } from '../src/engine.js';

const match = (visits, config = {}) => replay({ config: { start: 501, doubleOut: true, legsToWin: 1, players: ['A', 'B'], ...config }, visits });
const t = (total, dartsUsed) => ({ total, dartsUsed });

test('impossible three-dart totals', () => {
  const impossible = Array.from({ length: 181 }, (_, i) => i).filter((n) => !isPossibleTotal(n));
  assert.deepEqual(impossible, [163, 166, 169, 172, 173, 175, 176, 178, 179]);
  assert.ok(scoreVisit(501, true, t(179)).error);
  assert.ok(scoreVisit(501, true, t(181)).error);
});

test('double-out finishes: the known bogey numbers, and every route adds up', () => {
  const none = [];
  for (let n = 2; n <= 170; n++) {
    const route = checkout(n);
    if (!route) { none.push(n); continue; }
    assert.equal(route.reduce((s, d) => s + dartValue(d), 0), n);
    assert.equal(route.at(-1).m, 2);
  }
  assert.deepEqual(none, [159, 162, 163, 165, 166, 168, 169]);
  assert.equal(checkout(171), null);
  assert.equal(checkout(1), null);
  assert.deepEqual(checkout(170).map(dartLabel), ['T20', 'T20', 'Bull']);
  assert.deepEqual(checkout(100).map(dartLabel), ['T20', 'D20']);
  assert.deepEqual(checkout(40).map(dartLabel), ['D20']);
});

test('busts leave the score alone', () => {
  for (const [left, visit] of [[40, t(41)], [40, t(39)], [40, { bust: true }],
    [20, { darts: [{ m: 1, n: 20 }] }], [32, { darts: [{ m: 1, n: 16 }, { m: 1, n: 15 }] }]]) {
    const r = scoreVisit(left, true, visit);
    assert.equal(r.bust, true);
    assert.equal(r.left, left);
    assert.equal(r.scored, 0);
  }
});

test('any finish allows a single, and leaving 1', () => {
  assert.equal(scoreVisit(20, false, { darts: [{ m: 1, n: 20 }] }).finished, true);
  assert.equal(scoreVisit(40, false, t(39)).left, 1);
  assert.equal(scoreVisit(1, false, t(1)).finished, true);
});

test('a finish that needs a double cannot be claimed as a total', () => {
  assert.ok(scoreVisit(159, true, t(159)).error);
});

test('nine-dart leg wins the match', () => {
  const s = match([t(180), t(60), t(180), t(60), t(141, 3)]);
  assert.equal(s.winner, 0);
  assert.equal(s.players[0].bestLeg, 9);
  assert.equal(s.players[0].ton80s, 2);
  assert.equal(s.players[0].highFinish, 141);
  assert.equal(average(s.players[0]), 167);
  assert.equal(s.players[1].left, 381);
});

test('legs reset scores and alternate the throw', () => {
  const s = match([t(180), t(0), t(121, 3)], { start: 301, legsToWin: 2 });
  assert.equal(s.winner, null);
  assert.equal(s.leg, 2);
  assert.equal(s.turn, 1);
  assert.deepEqual(s.players.map((p) => [p.left, p.legs]), [[301, 1], [301, 0]]);
});

test('darts used on a finish cannot be fewer than it takes', () => {
  assert.equal(scoreVisit(100, true, t(100, 1)).dartsUsed, 2);
  assert.equal(scoreVisit(40, true, t(40, 1)).dartsUsed, 1);
});

test('keeps each player\'s last four scores of the leg with what was left, oldest first', () => {
  const visits = [t(60), t(41), t(100), { bust: true }, t(26), t(0), t(45), t(81), t(85)];
  assert.deepEqual(match(visits).players.map((p) => p.recent.map((r) => [r.score, r.left])),
    [[[100, 341], [26, 315], [45, 270], [85, 185]], [[41, 460], ['Bust', 460], [0, 460], [81, 379]]]);
  const nextLeg = match([t(180), t(60), t(121, 3)], { start: 301, legsToWin: 2 });
  assert.deepEqual(nextLeg.players.map((p) => p.recent), [[], []]);
});
