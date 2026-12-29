// Microphone (speech recognition) and caller (spoken scores), using what's
// built into the phone's browser. The two never run at once, or the app would
// hear itself call a score and enter it again.
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;

export const voiceProblem = () => {
  if (!window.isSecureContext) return 'Voice needs a secure (https) page. Start the app with "npm run phone".';
  if (!Recognition) return "This browser can't do voice entry. Try Safari on iPhone or Chrome on Android.";
  return null;
};

const START_LIMIT = 3000; // a start that hasn't taken by now never will
const STOP_LIMIT = 1000;
const SETTLE = 1800; // words left hanging this long are taken as finished
const REFRESH = 20000; // a quiet session is renewed, in case it has died silently

/**
 * Keeps the microphone open while it's switched on. Phones let a session lapse
 * after each phrase, and don't always say so, so every step has a time limit
 * and a stuck session is thrown away and replaced.
 */
export function createListener({ onHeard, onInterim, onChange, onError }) {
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

  const log = (...args) => { if (import.meta.env?.DEV) console.debug('[mic]', ...args); };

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

    mine.onstart = live(() => {
      if (phase !== 'starting') return;
      everLive = true;
      enter('live', REFRESH, shut);
    });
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
      onInterim(texts[0]);
    });
    mine.onerror = live((e) => {
      log('error', e.error);
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        fail(everLive ? 'The phone switched the microphone off. Tap Speak score to carry on.'
          : 'The microphone is blocked. Allow it for this page in the browser settings. On iPhone, Dictation must be on too.');
      } else if (e.error === 'network') fail('Voice needs an internet connection on this phone.');
      else if (e.error !== 'no-speech' && e.error !== 'aborted') fails++;
    });
    mine.onend = live(() => {
      if (phase === 'starting') fails++;
      if (phase === 'live' && pending) deliver();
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
    enter('idle');
    reopen(200 + fails * 300);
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
    log('heard', texts);
    if (wanted && !paused) onHeard(texts);
  }

  function fail(text) { stop(); onError(text); }
  function start() { wanted = true; fails = 0; onChange(); open(); }
  function stop() { wanted = false; clearTimeout(retry); shut(); onChange(); }

  return {
    start, stop,
    /** Switched on, whether or not it can hear right now. */
    get on() { return wanted; },
    /** Can hear right now. */
    get live() { return wanted && phase === 'live'; },
    pause() { paused = true; clearTimeout(retry); shut(); },
    resume() { paused = false; reopen(200); },
  };
}

let speaking = 0;
/** Says something, holding the microphone off until it has finished. */
export function say(text, listener) {
  if (!('speechSynthesis' in window)) return;
  const id = ++speaking;
  speechSynthesis.cancel();
  listener.pause();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'en-GB';
  u.rate = 1.1;
  let timer;
  const done = () => {
    clearTimeout(timer);
    if (id === speaking) { speaking++; listener.resume(); }
  };
  u.onend = done;
  u.onerror = done;
  timer = setTimeout(done, 1500 + text.length * 110); // some phones never report the end
  speechSynthesis.speak(u);
}
export function hush(listener) {
  speaking++;
  window.speechSynthesis?.cancel();
  listener.resume();
}
