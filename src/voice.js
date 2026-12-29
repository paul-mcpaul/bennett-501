// Microphone (speech recognition) and caller (spoken scores), using what's
// built into the phone's browser. The two never run at once, or the app would
// hear itself call a score and enter it again.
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
  if (!window.isSecureContext) return 'Voice needs a secure (https) page. Start the app with "npm run phone".';
  if (!Recognition) return "This browser can't do voice entry. Try Safari on iPhone or Chrome on Android.";
  return null;
};

const START_LIMIT = 3000; // a start that hasn't taken by now never will
const STOP_LIMIT = 1000;
const SETTLE = 1800; // words left hanging this long are taken as finished
const LAPSE = 1200; // a gap shorter than this isn't worth telling the player about
const REFRESH = 20000; // a quiet session is renewed, in case it has died silently

/**
 * Keeps the microphone open while it's switched on. Phones let a session lapse
 * after each phrase, and don't always say so, so every step has a time limit
 * and a stuck session is thrown away and replaced.
 */
export function createListener({ onHeard, onInterim, onChange, onError, onClose = () => {} }) {
  let wanted = false; // the player has the mic switched on
  let paused = false; // the caller is speaking
  let rec = null;
  let phase = 'idle'; // idle | starting | live | stopping
  let pending = null; // words heard but not yet marked final
  let delivered = false; // one phrase per session
  let fails = 0;
  let everLive = false;
  let limit; // time limit on the current phase
  let settle;
  let retry;
  let hearing = false; // someone is speaking right now
  let told = true; // the player knows it's closed
  let lapse;

  // Tells the player the microphone has closed: at once when it's done with
  // them, or after a moment if a lapsed session hasn't come straight back.
  function closed() {
    clearTimeout(lapse);
    if (told) return;
    told = true;
    onClose();
  }
  function lapsed() {
    clearTimeout(lapse);
    if (!told) lapse = setTimeout(closed, LAPSE);
  }
  function setHearing(value) {
    if (hearing === value) return;
    hearing = value;
    onChange();
  }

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
    const live = (f) => (e) => { if (rec === mine) f(e); };

    if (PHONE_TEST) {
      for (const name of ['start', 'audiostart', 'soundstart', 'speechstart', 'speechend', 'soundend', 'audioend', 'nomatch', 'end']) {
        mine.addEventListener(name, () => log('  phone:', name, rec === mine ? '' : '(old session)'));
      }
      mine.addEventListener('result', (e) => {
        const r = e.results[e.results.length - 1];
        log('  phone: result', r.isFinal ? 'final' : 'interim', Array.from(r, (a) => a.transcript), `phase=${phase} delivered=${delivered}`);
      });
    }
    mine.onstart = live(() => {
      if (phase !== 'starting') return;
      everLive = true;
      told = false;
      clearTimeout(lapse);
      enter('live', REFRESH, () => { lapsed(); shut(); });
    });
    mine.onspeechstart = live(() => { if (phase === 'live') setHearing(true); });
    mine.onspeechend = live(() => setHearing(false));
    mine.onresult = live((e) => {
      if (delivered || (phase !== 'live' && phase !== 'starting')) return;
      const result = e.results[e.results.length - 1];
      const texts = Array.from(result, (alt) => alt.transcript.trim()).filter(Boolean);
      if (!texts.length) return;
      fails = 0;
      pending = texts;
      if (result.isFinal) return deliver();
      clearTimeout(settle);
      settle = setTimeout(deliver, SETTLE); // Safari sometimes never marks words final
      hearing = true;
      onInterim(texts[0]);
    });
    mine.onerror = live((e) => {
      log('  phone: error', e.error, e.message || '');
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        fail(everLive ? 'The phone switched the microphone off. Tap Speak score to carry on.'
          : 'The microphone is blocked. Allow it for this page in the browser settings. On iPhone, Dictation must be on too.');
      } else if (e.error === 'network') fail('Voice needs an internet connection on this phone.');
      else if (e.error !== 'no-speech' && e.error !== 'aborted') fails++;
    });
    mine.onend = live(() => {
      if (phase === 'starting') fails++;
      if (phase === 'live' && pending) deliver();
      else if (phase === 'live') lapsed();
      ended();
    });
    return mine;
  }

  function open() {
    clearTimeout(retry);
    if (!wanted || paused || phase !== 'idle') return;
    if (fails >= 5) return fail('The microphone keeps stopping. Tap Speak score to try again.');
    rec ??= make();
    pending = null;
    delivered = false;
    enter('starting', START_LIMIT, () => { log('start stalled'); fails++; discard(); });
    try { rec.start(); } catch (e) { log('start refused', e.message); fails++; discard(); }
  }

  // Ends the session, then waits for the phone to confirm before reopening.
  function shut() {
    clearTimeout(settle);
    if (phase !== 'starting' && phase !== 'live') return;
    hearing = false;
    enter('stopping', STOP_LIMIT, discard);
    try { rec.abort(); } catch { discard(); }
  }

  function discard() {
    const old = rec;
    rec = null;
    try { old?.abort(); } catch { /* already stopped */ }
    ended();
  }

  function ended() {
    clearTimeout(settle);
    pending = null;
    hearing = false;
    enter('idle');
    reopen(350 + fails * 300);
  }

  function reopen(ms) {
    clearTimeout(retry);
    if (wanted && !paused) retry = setTimeout(open, ms);
  }

  function deliver() {
    const texts = pending;
    pending = null;
    if (!texts || delivered) return;
    delivered = true;
    shut();
    closed();
    log('heard', texts);
    if (wanted && !paused) onHeard(texts);
  }

  function fail(text) { stop(); onError(text); }
  function start() { wanted = true; fails = 0; onChange(); open(); }
  function stop() { wanted = false; clearTimeout(retry); shut(); closed(); onChange(); }

  return {
    start, stop,
    /** Switched on, whether or not it can hear right now. */
    get on() { return wanted; },
    /** Can hear right now. */
    get live() { return wanted && phase === 'live'; },
    /** Someone is speaking right now. */
    get hearing() { return wanted && phase === 'live' && hearing; },
    pause() { paused = true; clearTimeout(retry); shut(); closed(); },
    resume() { paused = false; reopen(350); },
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
/** A short falling two-note bing: the microphone has closed. */
export async function bing() {
  if (!audio) return;
  try {
    if (audio.state !== 'running') await Promise.race([audio.resume(), new Promise((r) => setTimeout(r, 200))]);
    log('bing', audio.state);
    if (audio.state !== 'running') return;
    const t = audio.currentTime;
    for (const [freq, at] of [[1175, 0], [784, 0.09]]) {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t + at);
      gain.gain.exponentialRampToValueAtTime(0.4, t + at + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.2);
      osc.connect(gain).connect(audio.destination);
      osc.start(t + at);
      osc.stop(t + at + 0.22);
    }
  } catch (e) { log('bing failed', e.message); }
}

let speaking = 0;
/** Says something, holding the microphone off until it has finished. */
export function say(text, listener) {
  if (!('speechSynthesis' in window)) return;
  const id = ++speaking;
  log('caller says', text);
  speechSynthesis.cancel();
  listener.pause();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'en-GB';
  u.rate = 1.1;
  let timer;
  const done = () => {
    clearTimeout(timer);
    log('caller finished', id === speaking ? '' : '(replaced)');
    if (id === speaking) { speaking++; listener.resume(); }
  };
  u.onend = done;
  u.onerror = done;
  timer = setTimeout(done, 1500 + text.length * 110); // some phones never report the end
  // Let the closing bing finish first.
  setTimeout(() => { if (id === speaking) speechSynthesis.speak(u); }, listener.on ? 250 : 0);
}
export function hush(listener) {
  speaking++;
  window.speechSynthesis?.cancel();
  listener.resume();
}
