// Microphone (speech recognition) and caller (spoken scores), using what's
// built into the phone's browser.
import { rankVoices, spellOut } from './caller.js';
import { createNativeListener, phone } from './native.js';

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;

// While testing with `npm run phone`, notes go to voice.log on the computer.
const PHONE_TEST = import.meta.env?.MODE === 'phone' && import.meta.env.DEV;
function log(...args) {
  if (!PHONE_TEST) return;
  const line = `${new Date().toISOString().slice(11, 23)} ${args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')}`;
  fetch('/__voice-log', { method: 'POST', body: line }).catch(() => {});
}
if (PHONE_TEST) log('--- page opened', navigator.userAgent);

export const voiceProblem = () => {
  if (phone) return null;
  if (!window.isSecureContext) return 'Voice needs a secure (https) page. Start the app with "npm run phone".';
  if (!Recognition) return "This browser can't do voice entry. Try Safari on iPhone or Chrome on Android.";
  return null;
};

const START_LIMIT = 1500; // a start that hasn't taken by now never will
const STOP_LIMIT = 2000; // how long to wait for the final words after letting go
// Words reach the page well after they're spoken, and an iPhone throws away any
// still on their way when told to stop. So after letting go, keep going until:
const QUIET = 800; // nothing new for this long since the last words,
const UNFINISHED = 1500; // or this long if they stop mid-score ("100 and"),
const SILENT = 1900; // or this long with no words at all.
const TAP = 300; // a hold shorter than this was only a tap
const LONGEST = 20000; // in case the phone never reports the finger lifting

/**
 * Push to talk: listens from press() to release(), then hands over what was
 * said. The words shown while speaking run behind ("40" on the way to "46"), so
 * after letting go it waits for them to settle. Phones don't always
 * report starting or stopping, so each step has a time limit.
 */
export function createListener(handlers) {
  if (phone) return createNativeListener(phone, handlers);
  const { onHeard, onInterim, onChange, onError, onClose } = handlers;
  let held = false; // the button is down
  let awaiting = false; // let go, waiting for the final words
  let rec = null;
  let phase = 'idle'; // idle | starting | live | stopping
  let said = []; // finished phrases during this hold, each a list of guesses
  let pending = null; // guesses for the phrase still being spoken
  let hearing = false;
  let opened = false; // the microphone opened during this hold
  let everLive = false;
  let fails = 0;
  let limit;
  let retry;
  let tail;
  let longest;
  let pressedAt = 0;
  let changedAt = 0; // when the words last changed

  function enter(next, ms, onLimit) {
    phase = next;
    clearTimeout(limit);
    if (ms) limit = setTimeout(onLimit, ms);
    log(next);
    onChange();
  }

  function make() {
    const mine = new Recognition();
    mine.lang = 'en-GB';
    mine.interimResults = true;
    mine.maxAlternatives = 5;
    mine.continuous = false;
    if (PHONE_TEST) {
      for (const name of ['start', 'audiostart', 'speechstart', 'speechend', 'audioend', 'nomatch', 'end']) {
        mine.addEventListener(name, () => log('  phone:', name, rec === mine ? '' : '(old session)'));
      }
    }
    const current = (f) => (e) => { if (rec === mine) f(e); };

    mine.onstart = current(() => {
      if (phase !== 'starting') return;
      everLive = true;
      opened = true;
      enter('live');
    });
    mine.onspeechstart = current(() => { if (held) { hearing = true; onChange(); } });
    mine.onresult = current((e) => {
      const result = e.results[e.results.length - 1];
      const texts = Array.from(result, (alt) => alt.transcript.trim()).filter(Boolean);
      log('  phone: result', result.isFinal ? 'final' : 'interim', texts, `held=${held}`);
      if (!texts.length || !(held || awaiting)) return;
      fails = 0;
      hearing = true;
      if (texts[0] !== pending?.[0]) changedAt = Date.now();
      pending = texts;
      if (result.isFinal) keepPhrase();
      onInterim(phrases()[0]);
      if (!awaiting) return;
      if (result.isFinal) complete();
      else settle();
    });
    mine.onerror = current((e) => {
      log('  phone: error', e.error, e.message || '');
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        fail(everLive ? 'The phone switched the microphone off. Hold the button to try again.'
          : 'The microphone is blocked. Allow it for this page in the browser settings. On iPhone, Dictation must be on too.');
      } else if (e.error === 'network') fail('Voice needs an internet connection on this phone.');
      else if (e.error !== 'no-speech' && e.error !== 'aborted') fails++;
    });
    mine.onend = current(() => {
      if (phase === 'starting') fails++;
      ended();
    });
    return mine;
  }

  function open() {
    clearTimeout(retry);
    if (!held || phase !== 'idle') return;
    if (fails >= 4) return fail("The microphone won't open. Let go and try again.");
    rec ??= make();
    enter('starting', START_LIMIT, () => { log('start stalled'); fails++; discard(); });
    try { rec.start(); } catch (e) { log('start refused', e.message); fails++; discard(); }
  }

  // Gives up on this session and uses a fresh one next time.
  function discard() {
    const old = rec;
    rec = null;
    try { old?.abort(); } catch { /* already stopped */ }
    ended();
  }

  // A session is over: hand over the words, or carry on if the button is still down.
  function ended() {
    keepPhrase();
    hearing = false;
    enter('idle');
    if (awaiting) complete();
    else if (held) retry = setTimeout(open, 100 + fails * 250);
  }

  function keepPhrase() {
    if (pending) said.push(pending);
    pending = null;
  }
  /** Everything said during this hold, with each guess for the last part. */
  function phrases() {
    const all = pending ? [...said, pending] : said;
    if (!all.length) return [];
    const before = all.slice(0, -1).map((guesses) => guesses[0]);
    return all.at(-1).map((guess) => [...before, guess].join(' '));
  }

  function closeMic() {
    clearTimeout(tail);
    if (!opened) return;
    opened = false;
    onClose();
  }

  function complete() {
    if (!awaiting) return;
    closeMic();
    keepPhrase();
    awaiting = false;
    const texts = phrases();
    said = [];
    if (phase === 'live' || phase === 'stopping') abort();
    log('heard', texts);
    onHeard(texts);
  }

  function abort() {
    enter('stopping', 1000, discard);
    try { rec.abort(); } catch { discard(); }
  }

  function press() {
    if (held) return;
    complete(); // a quick second press: settle the last one first
    log('pressed');
    held = true;
    pressedAt = Date.now();
    said = [];
    pending = null;
    opened = false;
    fails = 0;
    longest = setTimeout(release, LONGEST);
    onChange();
    open();
  }

  function release() {
    if (!held) return;
    log('let go');
    held = false;
    hearing = false;
    awaiting = true;
    clearTimeout(longest);
    clearTimeout(retry);
    if (phase === 'starting' || Date.now() - pressedAt < TAP) {
      if (phase === 'starting') abort();
      return complete();
    }
    onChange();
    settle();
  }

  // Let go: closes the microphone once the words have stopped changing.
  function settle() {
    clearTimeout(tail);
    const words = phrases()[0];
    if (!pending && said.length) return finish(); // already final
    const wait = !words ? SILENT : /\b(and|hundred|single|double|treble|triple)$/i.test(words) ? UNFINISHED : QUIET;
    tail = setTimeout(finish, Math.max(50, wait - (words ? Date.now() - changedAt : 0)));
  }

  function finish() {
    closeMic();
    if (phase !== 'live') return complete();
    enter('stopping', STOP_LIMIT, () => { complete(); if (phase !== 'idle') discard(); });
    try { rec.stop(); } catch { complete(); }
  }

  /** Stops at once and forgets what was said. */
  function cancel() {
    if (!held && !awaiting) return;
    held = awaiting = hearing = false;
    said = [];
    pending = null;
    clearTimeout(longest);
    clearTimeout(retry);
    closeMic();
    if (phase === 'starting' || phase === 'live') abort();
    onChange();
  }

  function fail(text) { cancel(); onError(text); }

  return {
    press, release, cancel,
    /** What to show: '' off, 'wait' opening, 'open', 'hearing' or 'checking'. */
    get state() {
      if (awaiting) return 'checking';
      if (!held) return '';
      return phase !== 'live' ? 'wait' : hearing ? 'hearing' : 'open';
    },
  };
}

let audio = null;
/** Phones only allow sound that was set up by a tap, so call this from one. */
export function readyBing() {
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) return;
  audio ??= new Audio();
  audio.resume().catch(() => {});
}
async function play(name, notes) {
  if (!audio) return;
  try {
    if (audio.state !== 'running') await Promise.race([audio.resume(), new Promise((r) => setTimeout(r, 200))]);
    log(name, audio.state);
    if (audio.state !== 'running') return;
    for (const { freq, at, length, type = 'sine', volume = 0.4 } of notes) {
      const t = audio.currentTime + at;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(volume, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
      osc.connect(gain).connect(audio.destination);
      osc.start(t);
      osc.stop(t + length + 0.02);
    }
  } catch (e) { log(name, 'failed', e.message); }
}
/** A short falling two-note bing: the microphone has closed. */
export const bing = () => play('bing', [{ freq: 1175, at: 0, length: 0.2 }, { freq: 784, at: 0.09, length: 0.2 }]);
/** Two low buzzes, after any bing: that score didn't go in. */
export const buzz = () => play('buzz', [0.2, 0.5].map((at) => ({ freq: 165, at, length: 0.26, type: 'sawtooth', volume: 0.5 })));

let speaking = 0;
const synth = window.speechSynthesis;
/** The phone's better English voices, best first. The list can arrive late: see onVoices. */
let phoneVoices = [];
export const voices = () => rankVoices(phone ? phoneVoices : synth?.getVoices?.() ?? []);
export function onVoices(changed) {
  if (phone) {
    const load = () => phone.voices().then((all) => { phoneVoices = all.voices; changed(); }, () => {});
    phone.addListener('voices', load); // back from Settings, perhaps with a new one
    return load();
  }
  if (!synth) return;
  synth.addEventListener?.('voiceschanged', changed);
  // Safari starts with an empty list and doesn't always say when it fills: ask now, and keep looking.
  let tries = 0;
  const look = () => {
    const all = synth.getVoices();
    if (all.length || ++tries > 40) {
      log('voices', `${all.length} after ${tries} tries`, all.filter((v) => /^en/i.test(v.lang)).map((v) => `${v.name}|${v.lang}|${v.voiceURI}`));
      if (all.length) changed();
    } else setTimeout(look, 500);
  };
  look();
}

/** Calls something out, once the closing bing has finished, in the chosen voice or the best there is. */
export function say(text, { voice: uri, rate = 1 } = {}) {
  const id = ++speaking;
  if (phone) {
    const voice = voices().find((v) => v.voiceURI === uri) ?? voices()[0];
    setTimeout(() => { if (id === speaking) phone.say({ text: spellOut(text), voice: voice?.voiceURI, rate }); }, 250);
    return;
  }
  if (!synth) return;
  synth.cancel();
  const u = new SpeechSynthesisUtterance(spellOut(text));
  const all = voices();
  const voice = all.find((v) => v.voiceURI === uri) ?? all[0];
  if (voice) u.voice = voice;
  u.lang = voice?.lang ?? 'en-GB';
  u.rate = rate;
  log('caller says', text, voice?.voiceURI ?? 'default voice');
  setTimeout(() => { if (id === speaking) synth.speak(u); }, 250);
}
export function hush() {
  speaking++;
  if (phone) phone.hush();
  else synth?.cancel();
}

const SHAKES = { tap: 25, warning: [60, 60, 60], error: [120, 80, 120] };
/** kind: tap, warning or error. Safari can't vibrate; the iPhone app can. */
export function vibrate(kind) {
  if (phone) phone.vibrate({ kind });
  else navigator.vibrate?.(SHAKES[kind]);
}
