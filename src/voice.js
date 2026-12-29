// Microphone (speech recognition) and caller (spoken scores), using what's
// built into the phone's browser. The two never run at once, or the app would
// hear itself call a score and enter it again.
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;

export const voiceProblem = () => {
  if (!window.isSecureContext) return 'Voice needs a secure (https) page. Start the app with "npm run phone".';
  if (!Recognition) return "This browser can't do voice entry. Try Safari on iPhone or Chrome on Android.";
  return null;
};

export function createListener({ onHeard, onInterim, onChange, onError }) {
  let wanted = false; // the player has the mic switched on
  let paused = false; // the caller is speaking
  let session = null;
  let quickFails = 0;

  function open() {
    if (!wanted || paused || session) return;
    const rec = new Recognition();
    const mine = { rec, pending: null, startedAt: Date.now() };
    session = mine;
    rec.lang = 'en-GB';
    rec.interimResults = true;
    rec.maxAlternatives = 5;
    rec.continuous = false;

    const deliver = (texts) => {
      mine.pending = null;
      if (wanted && !paused && session === mine) onHeard(texts);
    };
    rec.onresult = (e) => {
      const result = e.results[e.results.length - 1];
      const texts = Array.from(result, (alt) => alt.transcript.trim()).filter(Boolean);
      if (!texts.length || session !== mine) return;
      quickFails = 0;
      if (result.isFinal) deliver(texts);
      else { mine.pending = texts; onInterim(texts[0]); }
    };
    rec.onerror = (e) => {
      if (session !== mine) return;
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        stop();
        onError('The microphone is blocked. Allow it for this page in the browser settings. On iPhone, Dictation must be on too.');
      } else if (e.error === 'audio-capture') {
        stop();
        onError('No microphone found.');
      } else if (e.error === 'network') {
        stop();
        onError('Voice needs an internet connection on this phone.');
      }
    };
    rec.onend = () => {
      if (session !== mine) return;
      // Safari sometimes ends without marking the last words as final.
      if (mine.pending) deliver(mine.pending);
      if (session === mine) session = null;
      quickFails = Date.now() - mine.startedAt < 500 ? quickFails + 1 : 0;
      if (quickFails >= 6) {
        stop();
        onError('The microphone keeps stopping. Tap it to try again.');
      } else if (wanted) setTimeout(open, 150 + quickFails * 200);
    };
    try { rec.start(); } catch { session = null; stop(); onError("The microphone didn't start. Tap it to try again."); }
  }

  function close() {
    const old = session;
    session = null;
    try { old?.rec.abort(); } catch { /* already stopped */ }
  }
  function start() { wanted = true; quickFails = 0; onChange(true); open(); }
  function stop() { wanted = false; close(); onChange(false); }

  return {
    start, stop,
    get on() { return wanted; },
    pause() { paused = true; close(); },
    resume() { paused = false; setTimeout(open, 100); },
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
