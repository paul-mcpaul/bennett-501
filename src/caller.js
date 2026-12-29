// What the caller says and which of the phone's voices says it.

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen',
  'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

/** 121 → "one hundred and twenty-one", as a caller would say it. Up to 999. */
export function inWords(n) {
  if (n >= 100) return `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` and ${inWords(n % 100)}` : ''}`;
  if (n >= 20) return TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : '');
  return ONES[n];
}

/** Some voices read digits badly ("one eighty", "one hundred eighty"), so give them words. */
export const spellOut = (text) => text.replace(/\d{1,3}(?!\d)/g, (n) => inWords(Number(n)));

// Joke voices, and the old robotic ones phones still list alongside the good ones.
const POOR = /^(albert|bad news|bahh|bells|boing|bubbles|cellos|deranged|fred|good news|hysterical|jester|junior|kathy|organ|pipe organ|princess|ralph|superstar|trinoids|whisper|wobble|zarvox|eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley)\b/i;
const FINE = /premium|enhanced|natural|neural|siri/i;
const ACCENTS = { 'en-GB': 'British', 'en-IE': 'Irish', 'en-AU': 'Australian', 'en-US': 'American', 'en-ZA': 'South African', 'en-IN': 'Indian', 'en-CA': 'Canadian', 'en-NZ': 'New Zealand' };

const langOf = (v) => v.lang.replace('_', '-');
function score(v) {
  const accent = langOf(v).startsWith('en-GB') ? 100 : /^en-(IE|AU)/.test(langOf(v)) ? 40 : 10;
  const described = `${v.name} ${v.voiceURI}`;
  return accent + (FINE.test(described) ? 50 : 0) + (/google|online/i.test(described) ? 30 : 0) - (/super-compact/i.test(described) ? 20 : 0);
}

/** The English voices worth offering, best first. An iPhone lists some twice, in two qualities: keep the better. */
export function rankVoices(voices) {
  const english = voices.filter((v) => /^en\b/i.test(langOf(v)));
  const good = english.filter((v) => !POOR.test(v.name));
  return (good.length ? good : english).sort((a, b) => score(b) - score(a))
    .filter((v, i, all) => all.findIndex((w) => w.name === v.name && w.lang === v.lang) === i).slice(0, 12);
}

export function describeVoice(v) {
  const name = v.name.replace(/\s*\(.*\)|^Microsoft |^Google /g, '').replace(/ Online.*| - English.*/, '').trim();
  return { name, detail: [ACCENTS[langOf(v).slice(0, 5)] ?? 'English', FINE.test(`${v.name} ${v.voiceURI}`) && 'higher quality'].filter(Boolean).join(', ') };
}
