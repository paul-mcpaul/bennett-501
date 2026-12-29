// Turns what the phone heard into a command. Deliberately strict: a phrase
// with any word that isn't part of a score is ignored, so chat near the board
// doesn't get scored.
//
//   { type: 'total', total }   "one forty", "ton eighty", "26"
//   { type: 'darts', darts }   "treble 20, 5, 1", "double sixteen"
//   { type: 'bust' | 'undo' | 'enter' }
//   { type: 'correct', then }  "correction, sixty"

const UNITS = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS = { twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const FILLER = new Set(['and', 'a', 'score', 'scored', 'please', 'thats', 'is', 'darts', 'dart', 'points', 'um', 'er', 'its', 'it', 'was']);
const MULTIPLIER = { single: 1, double: 2, doubles: 2, treble: 3, trebles: 3, triple: 3, trouble: 3, tremble: 3 };
// Only trusted next to another score word: on their own they're just chat.
const SOUNDS_LIKE = { to: 'two', too: 'two', for: 'four', won: 'one', ate: 'eight', tree: 'three', free: 'three', sex: 'six', tan: 'ten' };
const PHRASES = {
  undo: ['undo', 'undo that', 'go back', 'scratch that', 'delete that'],
  bust: ['bust', 'busted', 'no score', 'bust no score', 'nothing'],
  enter: ['enter', 'next', 'next player', 'done'],
};
const CORRECTION = /^(?:correction|change that to|change to|make that|no make that|undo)\s+(.+)$/;

export function parseVoice(text, { dartMode = false } = {}) {
  const clean = text.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  if (!clean) return null;
  for (const [type, phrases] of Object.entries(PHRASES)) if (phrases.includes(clean)) return { type };
  const correction = clean.match(CORRECTION);
  if (correction) {
    const then = parseScore(correction[1], dartMode);
    return then && { type: 'correct', then };
  }
  return parseScore(clean, dartMode);
}

/** The first of the recogniser's guesses that makes sense as a score. */
export function parseAlternatives(texts, options) {
  for (const text of texts) {
    const command = parseVoice(text, options);
    if (command) return command;
  }
  return null;
}

/** A number too big to be a score ("181", "score 240"), or null. */
export function tooBig(texts) {
  for (const text of texts) {
    const words = text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter((w) => !FILLER.has(w));
    if (words.length === 1 && /^\d+$/.test(words[0]) && Number(words[0]) > 180) return Number(words[0]);
  }
  return null;
}

/** "two", "2 darts", "to": the answer to "how many darts?" */
export function parseDartCount(text) {
  const words = text.toLowerCase().replace(/[^a-z0-9 ]/g, '').split(/\s+/).filter((w) => w && !FILLER.has(w));
  if (words.length !== 1) return null;
  const word = SOUNDS_LIKE[words[0]] ?? words[0];
  const n = UNITS[word] ?? Number(word);
  return [1, 2, 3].includes(n) ? n : null;
}

function parseScore(clean, dartMode) {
  let words = clean
    .replace(/\b([dts])(\d{1,2})\b/g, (_, m, n) => `${{ d: 'double', t: 'treble', s: 'single' }[m]} ${n}`)
    .replace(/\b(single|double|treble|triple)(\d{1,2})\b/g, '$1 $2')
    .replace(/\bbulls ?eye\b|\bbulls\b/g, 'bull')
    .split(' ');
  if (words[0] === 'and') return null; // the start was missed: "and forty" may have been 140
  words = words.filter((w) => !FILLER.has(w));
  if (words.length > 1) words = words.map((w) => SOUNDS_LIKE[w] ?? w);
  // Phones run separate darts together: "20 19 18" can arrive as "201918".
  if (dartMode) words = words.flatMap((w) => (/^((1\d|20|25)){2,3}$/.test(w) ? w.match(/\d\d/g) : w));
  if (!words.length) return null;

  const tokens = tokenise(words);
  if (!tokens) return null;

  const spoken = tokens.some((t) => typeof t !== 'number');
  if (spoken) return toDarts(tokens);

  const single = (n) => (n >= 0 && n <= 20) || n === 25;
  if (tokens.length === 1) {
    const [n] = tokens;
    if (dartMode && single(n)) return toDarts(tokens);
    return n <= 180 ? { type: 'total', total: n } : null;
  }
  if (tokens.length === 2) {
    const [a, b] = tokens;
    if (a === 100 && b <= 80) return { type: 'total', total: 100 + b };
    if (a === 1 && b >= 10 && b <= 80 && !dartMode) return { type: 'total', total: 100 + b }; // "one forty"
  }
  return tokens.every(single) ? toDarts(tokens) : null;
}

// Words to numbers and dart words. Null if anything isn't recognised.
function tokenise(words) {
  const out = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (/^\d+$/.test(w)) {
      // "1 hundred"
      if (words[i + 1] === 'hundred' && w === '1') continue;
      out.push(Number(w));
    } else if (w in TENS) {
      const unit = UNITS[words[i + 1]];
      if (unit >= 1 && unit <= 9) { out.push(TENS[w] + unit); i++; } else out.push(TENS[w]);
    } else if (w === 'one' && ['oh', 'o'].includes(words[i + 1]) && UNITS[words[i + 2]] <= 9) {
      out.push(100 + UNITS[words[i + 2]]); i += 2;
    } else if (w in UNITS) {
      if (w === 'one' && words[i + 1] === 'hundred') continue;
      out.push(UNITS[w]);
    } else if (w === 'hundred' || w === 'ton') out.push(100);
    else if (w in MULTIPLIER) out.push({ m: MULTIPLIER[w] });
    else if (w === 'bull') out.push({ bull: true });
    else if (w === 'outer') out.push({ outer: true });
    else if (['miss', 'missed', 'outside'].includes(w)) out.push({ miss: true });
    else return null;
  }
  return out;
}

function toDarts(tokens) {
  const darts = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const next = tokens[i + 1];
    if (typeof t === 'number') {
      if (t === 0) darts.push({ m: 0, n: 0 });
      else if (t <= 20 || t === 25) darts.push({ m: 1, n: t });
      else if (t === 50) darts.push({ m: 2, n: 25 });
      else return null;
    } else if (t.miss) darts.push({ m: 0, n: 0 });
    else if (t.bull) darts.push({ m: 2, n: 25 });
    else if (t.outer) {
      darts.push({ m: 1, n: 25 });
      if (next?.bull) i++;
    } else {
      if (next?.bull && t.m < 3) darts.push({ m: t.m, n: 25 });
      else if (typeof next === 'number' && ((next >= 1 && next <= 20) || (next === 25 && t.m < 3))) darts.push({ m: t.m, n: next });
      else return null;
      i++;
    }
  }
  return darts.length <= 3 ? { type: 'darts', darts } : null;
}
