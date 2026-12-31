// Cricket rules. Same shape as the X01 engine: a match is its settings plus a
// list of visits, replayed to get the state. Every visit is { darts: [{ m, n }] },
// and darts not entered are misses.
//
// Hit 20 to 15 and the bull three times each to close them (a double counts
// two, a treble three; the outer bull is one and the bull two). Further hits
// score that number until every opponent has closed it too. Close everything
// with at least as many points as anyone else to win the leg.

export const TARGETS = [20, 19, 18, 17, 16, 15, 25];

const freshMarks = () => Object.fromEntries(TARGETS.map((n) => [n, 0]));
const closedAll = (p) => TARGETS.every((n) => p.marks[n] === 3);

/** Applies one dart. Returns the marks that counted, the points, and whether it won the leg. */
function throwDart(players, index, { m, n }) {
  const p = players[index];
  let marks = 0;
  let points = 0;
  if (m && TARGETS.includes(n)) {
    const closing = Math.min(m, 3 - p.marks[n]);
    const extra = m - closing;
    p.marks[n] += closing;
    marks = closing;
    if (extra && players.some((q, i) => i !== index && q.marks[n] < 3)) {
      points = extra * n;
      p.score += points;
      marks += extra;
    }
  }
  return { marks, points, won: closedAll(p) && players.every((q) => p.score >= q.score) };
}

/**
 * Works out the whole state of a match. `pending` is darts thrown so far this
 * turn: they show on the board without ending the turn.
 */
export function replayCricket({ config, visits }, pending = []) {
  const { legsToWin, players: names } = config;
  const players = names.map((name) => ({
    name, legs: 0, score: 0, marks: freshMarks(), last: null,
    darts: 0, legDarts: 0, totalMarks: 0, bestRound: 0, bestLeg: null,
  }));
  const state = { players, turn: 0, leg: 1, winner: null, lastResult: null, wonLeg: false };

  let starter = null; // who threw first this leg
  for (const visit of visits) {
    if (state.winner !== null) break;
    if (visit.turn !== undefined) { state.turn = visit.turn; continue; } // someone was picked by hand
    const index = state.turn;
    starter ??= index;
    const p = players[index];
    const result = { player: index, marks: 0, points: 0, finished: false, dartsUsed: 3 };
    for (const [i, dart] of visit.darts.entries()) {
      const hit = throwDart(players, index, dart);
      result.marks += hit.marks;
      result.points += hit.points;
      if (hit.won) { result.finished = true; result.dartsUsed = i + 1; break; }
    }
    p.darts += result.dartsUsed;
    p.legDarts += result.dartsUsed;
    p.totalMarks += result.marks;
    p.bestRound = Math.max(p.bestRound, result.marks);
    p.last = result.marks;
    state.lastResult = result;
    state.turn = (index + 1) % players.length;

    if (result.finished) {
      p.legs++;
      p.bestLeg = Math.min(p.bestLeg ?? Infinity, p.legDarts);
      if (p.legs === legsToWin) state.winner = index;
      else {
        state.leg++;
        state.turn = (starter + 1) % players.length; // the throw alternates by leg
        starter = null;
        for (const q of players) Object.assign(q, { score: 0, marks: freshMarks(), legDarts: 0, last: null });
      }
    }
  }
  if (state.winner === null) for (const dart of pending) if (throwDart(players, state.turn, dart).won) state.wonLeg = true;
  return state;
}

export const marksPerRound = (p) => (p.darts ? (p.totalMarks / p.darts) * 3 : 0);
/** Everyone has closed it, so it's out of play. */
export const isDead = (state, n) => state.players.every((p) => p.marks[n] === 3);
