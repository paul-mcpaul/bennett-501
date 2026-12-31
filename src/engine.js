// X01 rules. A match is its settings plus the list of visits; everything on
// screen is worked out by replaying them, so undo is just dropping the last one.
//
// A visit is one of:
//   { total, dartsUsed? }  the three-dart score (dartsUsed matters on a finish)
//   { darts: [{ m, n }] }  each dart: m = 0 miss, 1, 2, 3; n = 1-20 or 25
//   { bust: true }

const SINGLES = [...Array.from({ length: 20 }, (_, i) => i + 1), 25];
const ALL_DARTS = SINGLES.flatMap((n) => (n === 25 ? [1, 2] : [1, 2, 3]).map((m) => ({ m, n })));

export const dartValue = (d) => d.m * d.n;

export function dartLabel(d) {
  if (!d.m) return 'Miss';
  if (d.n === 25) return d.m === 2 ? 'Bull' : '25';
  return ['', '', 'D', 'T'][d.m] + d.n;
}

const POSSIBLE_TOTALS = (() => {
  const values = [0, ...ALL_DARTS.map(dartValue)];
  const out = new Set();
  for (const a of values) for (const b of values) for (const c of values) out.add(a + b + c);
  return out;
})();

export const isPossibleTotal = (t) => POSSIBLE_TOTALS.has(t);

// How awkward a dart is, used to pick the route a player would actually choose.
const DOUBLES = [20, 16, 18, 12, 10, 8, 14, 6, 4, 9, 7, 15, 13, 11, 17, 19, 5, 3, 2, 1];
function cost(d, last) {
  if (last && d.m === 2) return d.n === 25 ? 12 : DOUBLES.indexOf(d.n) * 0.4;
  if (d.m === 1) return d.n === 25 ? 5 : 1;
  if (d.m === 3) return 4 + (20 - d.n) * 0.5;
  return d.n === 25 ? 14 : 9;
}

const routes = new Map();
/** Best way to finish `left` in at most `max` darts, or null. */
export function checkout(left, doubleOut = true, max = 3) {
  const key = `${left}|${doubleOut}|${max}`;
  if (!routes.has(key)) routes.set(key, findRoute(left, doubleOut, max));
  return routes.get(key);
}

function findRoute(left, doubleOut, max) {
  if (left < 1 || left > 180) return null;
  for (let count = 1; count <= max; count++) {
    let best = null;
    const walk = (rest, route, total) => {
      const last = route.length === count - 1;
      for (const d of ALL_DARTS) {
        const after = rest - dartValue(d);
        if (last ? after !== 0 || (doubleOut && d.m !== 2) : after < 1) continue;
        const sum = total + cost(d, last);
        if (best && sum >= best.sum) continue;
        if (last) best = { sum, route: [...route, d] };
        else walk(after, [...route, d], sum);
      }
    };
    walk(left, [], 0);
    if (best) return best.route;
  }
  return null;
}

/**
 * What a visit does to a score.
 * Returns { scored, left, bust, finished, dartsUsed } or { error }.
 */
export function scoreVisit(left, doubleOut, visit) {
  const bust = (dartsUsed) => ({ scored: 0, left, bust: true, finished: false, dartsUsed });
  if (visit.bust) return bust(3);

  if (visit.darts) {
    let rest = left;
    for (const [i, d] of visit.darts.entries()) {
      rest -= dartValue(d);
      if (rest < 0 || (doubleOut && (rest === 1 || (rest === 0 && d.m !== 2)))) return bust(i + 1);
      if (rest === 0) return { scored: left, left: 0, bust: false, finished: true, dartsUsed: i + 1 };
    }
    // Darts not entered are taken as misses.
    return { scored: left - rest, left: rest, bust: false, finished: false, dartsUsed: 3 };
  }

  const { total } = visit;
  if (!Number.isInteger(total) || !isPossibleTotal(total)) return { error: `${total} can't be scored with three darts` };
  const rest = left - total;
  if (rest < 0 || (doubleOut && rest === 1)) return bust(3);
  if (rest === 0) {
    const route = checkout(left, doubleOut);
    if (!route) return { error: `${left} can't be finished on a double. If they hit it, tap Bust.` };
    return { scored: total, left: 0, bust: false, finished: true, dartsUsed: Math.max(route.length, visit.dartsUsed ?? 3) };
  }
  return { scored: total, left: rest, bust: false, finished: false, dartsUsed: 3 };
}

/**
 * The visits after picking who throws next by hand, kept as { turn } among the
 * scores so undo takes it back. Picking again replaces it.
 */
export function pickTurn(visits, turn, turnOf) {
  const scores = visits.at(-1)?.turn !== undefined ? visits.slice(0, -1) : visits;
  return turnOf(scores) === turn ? scores : [...scores, { turn }];
}

/** Works out the whole state of a match from its settings and visits. */
export function replay({ config, visits }) {
  const { start, doubleOut, legsToWin, players: names } = config;
  const players = names.map((name) => ({
    name, left: start, legs: 0, points: 0, darts: 0, legDarts: 0, last: null, recent: [],
    highest: 0, tons: 0, ton40s: 0, ton80s: 0, bestLeg: null, highFinish: 0,
  }));
  const state = { players, turn: 0, leg: 1, winner: null, lastResult: null };

  let starter = null; // who threw first this leg
  for (const visit of visits) {
    if (state.winner !== null) break;
    if (visit.turn !== undefined) { state.turn = visit.turn; continue; } // someone was picked by hand
    const index = state.turn;
    starter ??= index;
    const p = players[index];
    const result = scoreVisit(p.left, doubleOut, visit);
    if (result.error) throw new Error(result.error);

    p.points += result.scored;
    p.darts += result.dartsUsed;
    p.legDarts += result.dartsUsed;
    p.left = result.left;
    p.last = result.bust ? 'Bust' : result.scored;
    p.recent = [...p.recent, { score: p.last, left: p.left }].slice(-4); // the last four this leg, oldest first
    p.highest = Math.max(p.highest, result.scored);
    if (result.scored === 180) p.ton80s++;
    else if (result.scored >= 140) p.ton40s++;
    else if (result.scored >= 100) p.tons++;

    state.lastResult = { ...result, player: index, leg: state.leg };
    state.turn = (index + 1) % players.length;

    if (result.finished) {
      p.legs++;
      p.highFinish = Math.max(p.highFinish, result.scored);
      p.bestLeg = Math.min(p.bestLeg ?? Infinity, p.legDarts);
      if (p.legs === legsToWin) state.winner = index;
      else {
        state.leg++;
        state.turn = (starter + 1) % players.length; // the throw alternates by leg
        starter = null;
        for (const q of players) Object.assign(q, { left: start, legDarts: 0, last: null, recent: [] });
      }
    }
  }
  return state;
}

export const average = (p) => (p.darts ? (p.points / p.darts) * 3 : 0);
