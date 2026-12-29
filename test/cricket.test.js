import test from 'node:test';
import assert from 'node:assert/strict';
import { isDead, marksPerRound, replayCricket } from '../src/cricket.js';

const d = (s) => (s === '-' ? { m: 0, n: 0 } : s === 'Bull' ? { m: 2, n: 25 } : { m: { D: 2, T: 3 }[s[0]] ?? 1, n: Number(s.replace(/^[DT]/, '')) });
const v = (s) => ({ darts: s ? s.split(' ').map(d) : [] });
const play = (visits, { players = ['A', 'B'], legsToWin = 1 } = {}, pending = '') =>
  replayCricket({ config: { players, legsToWin }, visits: visits.map(v) }, v(pending).darts);

test('closing takes three marks, then extra marks score', () => {
  const s = play(['20 D20 20']);
  assert.equal(s.players[0].marks[20], 3);
  assert.equal(s.players[0].score, 20);
  assert.equal(s.lastResult.marks, 4);
  assert.equal(s.turn, 1);
});

test('a treble that closes part-way scores the rest', () => {
  assert.equal(play(['D20 T20']).players[0].score, 40);
});

test('no points once every opponent has closed it', () => {
  let s = play(['T20', 'T20', 'T20']);
  assert.equal(s.players[0].score, 0);
  assert.equal(s.lastResult.marks, 0);
  assert.equal(isDead(s, 20), true);
  // With three players, one still open is enough to score.
  s = play(['T20', 'T20', '', 'T20'], { players: ['A', 'B', 'C'] });
  assert.equal(s.players[0].score, 60);
  assert.equal(isDead(s, 20), false);
});

test('bull counts two and outer one, worth 25 a mark', () => {
  const s = play(['Bull Bull 25']);
  assert.equal(s.players[0].marks[25], 3);
  assert.equal(s.players[0].score, 50);
});

test('misses and numbers below 15 do nothing', () => {
  const s = play(['14 T1 -']);
  assert.equal(s.lastResult.marks, 0);
  assert.equal(s.players[0].darts, 3);
});

test('closing everything with the lead wins, on that dart', () => {
  const s = play(['T20 T19 T18', '', 'T17 T16 T15', '', 'Bull 25 -']);
  assert.equal(s.winner, 0);
  assert.equal(s.players[0].bestLeg, 8);
  assert.equal(marksPerRound(s.players[0]), 21 / 8 * 3);
  assert.equal(s.players[0].bestRound, 9);
});

test('closing everything while behind does not win until level', () => {
  const closing = ['T20 T19 T18', 'T20 T17 17', 'T17 T16 T15', '', 'Bull 25'];
  // B is 17 ahead: A closes the board but has to catch up on something B hasn't closed.
  let s = play(closing);
  assert.equal(s.players[1].score, 17);
  assert.equal(s.winner, null);
  s = play([...closing, '', '19']);
  assert.equal(s.winner, 0);
  assert.equal(s.players[0].score, 19);
});

test('level on points is enough', () => {
  const s = play(['T20 T19 T18', 'T17 17', 'T16 T15 17', 'T20', 'D17 25 Bull']);
  assert.equal(s.players[1].score, 17);
  assert.equal(s.winner, null);
  assert.equal(play(['T20 T19 T18', '', 'T17 T16 T15', '', 'Bull 25']).winner, 0);
});

test('legs reset the board and alternate the throw', () => {
  const s = play(['T20 T19 T18', '20', 'T17 T16 T15', '', 'Bull 25'], { legsToWin: 2 });
  assert.equal(s.winner, null);
  assert.equal(s.leg, 2);
  assert.equal(s.turn, 1);
  assert.deepEqual(s.players.map((p) => [p.legs, p.score, p.marks[20]]), [[1, 0, 0], [0, 0, 0]]);
});

test('darts so far show without ending the turn', () => {
  const s = play([], {}, 'T20 20');
  assert.equal(s.turn, 0);
  assert.equal(s.players[0].score, 20);
  assert.equal(s.wonLeg, false);
  assert.equal(play(['T20 T19 T18', '', 'T17 T16 T15', ''], {}, 'Bull 25').wonLeg, true);
});

test('one player practising just closes the board', () => {
  const s = play(['T20 T20 T19', 'T18 T17 T16', 'T15 Bull 25'], { players: ['A'] });
  assert.equal(s.winner, 0);
  assert.equal(s.players[0].score, 0);
});
