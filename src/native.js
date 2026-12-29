// The iPhone app's own microphone, caller and vibration (ios-voice/). In a
// browser `phone` is null and voice.js uses what the browser offers instead.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { inWords } from './caller.js';
import { isPossibleTotal } from './engine.js';

export const phone = Capacitor.isNativePlatform() ? registerPlugin('BennettVoice') : null;

const TOTALS = ['no score', 'bust', ...Array.from({ length: 81 }, (_, i) => 180 - i).filter(isPossibleTotal).map(inWords)];
const DARTS = ['bull', 'outer bull', 'miss', ...['treble', 'double', 'single'].flatMap((ring) => Array.from({ length: 20 }, (_, i) => `${ring} ${inWords(20 - i)}`))];
/** The phrases to listen out for. Apple takes up to 100. */
export const expected = (byDart) => (byDart ? DARTS : TOTALS);

const TAP = 300; // a hold shorter than this was only a tap
const LONGEST = 20000; // in case the phone never reports the finger lifting
const ANSWER_LIMIT = 3000; // the phone itself gives up after 2 seconds

const PROBLEMS = {
  blocked: 'The microphone is blocked. Allow Microphone and Speech Recognition for Frankies 501 in the iPhone’s Settings.',
  unavailable: 'Speech recognition isn’t available right now. Try again in a moment.',
};

/** Push to talk through the iPhone app. Works like the browser one in voice.js. */
export function createNativeListener(plugin, { onHeard, onInterim, onChange, onError, onClose, expecting = () => [] }) {
  let state = ''; // '' off, 'wait' opening, 'open', 'hearing' or 'checking'
  let hold = 0; // which hold this is, so late answers to an earlier one are ignored
  let words = []; // every guess for what's been said, best first
  let before = ''; // said before the phone cut a hold short
  let opened = false;
  let everOpened = false;
  let losses = 0;
  let pressedAt = 0;
  let longest;
  let answer;

  const held = () => ['wait', 'open', 'hearing'].includes(state);
  const said = () => (words.length ? words.map((w) => `${before} ${w}`.trim()) : before ? [before] : []);
  const set = (next) => { state = next; onChange(); };

  plugin.addListener('words', ({ texts }) => {
    if (!held() && state !== 'checking') return;
    words = texts;
    if (held()) set('hearing');
    onInterim(said()[0]);
  });
  plugin.addListener('lost', () => {
    if (!held()) return;
    before = said()[0] ?? '';
    words = [];
    if (++losses > 3) return fail('The microphone keeps closing. Let go and try again.');
    set('wait');
    open();
  });

  function open() {
    const mine = hold;
    plugin.listen({ words: expecting() }).then(() => {
      if (mine !== hold || !held()) return;
      opened = everOpened = true;
      if (state === 'wait') set('open');
    }, (e) => {
      if (mine === hold && held()) fail(PROBLEMS[e.code ?? e.message] ?? "The microphone won't open. Let go and try again.");
    });
  }

  function reset() {
    hold++;
    clearTimeout(longest);
    clearTimeout(answer);
    if (opened) onClose();
    opened = false;
  }

  function hand(texts) {
    reset();
    set('');
    onHeard(texts);
  }

  function press() {
    if (held()) return;
    if (state === 'checking') hand(said()); // a quick second press: settle the last one first
    hold++;
    words = [];
    before = '';
    losses = 0;
    pressedAt = Date.now();
    longest = setTimeout(release, LONGEST);
    set('wait');
    open();
  }

  function release() {
    if (!held()) return;
    if (!everOpened) return cancel(); // iPhone is still asking for permission
    if (!opened || Date.now() - pressedAt < TAP) {
      plugin.cancel();
      return hand([]);
    }
    clearTimeout(longest);
    const mine = hold;
    set('checking');
    const done = (texts) => {
      if (mine !== hold) return;
      if (texts?.length) words = texts;
      hand(said());
    };
    answer = setTimeout(() => { plugin.cancel(); done(); }, ANSWER_LIMIT);
    plugin.finish().then(({ texts }) => done(texts), () => done());
  }

  /** Stops at once and forgets what was said. */
  function cancel() {
    if (!state) return;
    plugin.cancel();
    reset();
    set('');
  }

  function fail(text) { cancel(); onError(text); }

  return { press, release, cancel, get state() { return state; } };
}
