import '@fontsource/bitcount-grid-single-ink/400.css';
import splash from './splash.webp';
import pub from './pub.mp3';
import { version } from '../version.json';
import { average, checkout, dartLabel, dartValue, pickTurn, replay, scoreVisit } from './engine.js';
import { TARGETS, isDead, marksPerRound, replayCricket } from './cricket.js';
import { parseAlternatives, parseDartCount, tooBig } from './voice-parse.js';
import { bing, buzz, createListener, hush, onVoices, readyBing, say, vibrate, voiceProblem, voices } from './voice.js';
import { expected, phone } from './native.js';
import { describeVoice } from './caller.js';
import { store } from './store.js';

const app = document.getElementById('app');
const MAX_PLAYERS = 6;

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const nameOf = (names, i) => names[i].trim() || `Player ${i + 1}`;

let screen = 'home'; // home | setup | play | history | caller | about
let setup = { players: ['', ''], game: 'x01', start: 501, doubleOut: true, legsToWin: 3 };
let prefs = { mode: 'total', caller: true, voice: null, rate: 1 };
let match = null;
let state = null;
let history = [];
let entry = ''; // digits typed so far
let darts = []; // darts entered so far, when scoring by dart
let multiplier = 1;
let finishing = null; // a finishing total waiting for "how many darts?"
let notice = null; // { text, tone }
let interim = '';
let alarm = null; // { title, detail }: a score that didn't go in, shown large
let alarmTimer;
let legWon = null; // { name, legs } of whoever just won a leg, shown large until the next one starts
let leaving = false;
let wakeLock = null;

const listener = createListener({
  onHeard: (texts) => { interim = ''; heard(texts); },
  onInterim: (text) => { interim = text; paintVoice(); },
  onChange: () => paintVoice(),
  onClose: bing,
  expecting: () => expected(isCricket() || byDart()),
  onError: (text) => { interim = ''; notice = { text, tone: 'bad' }; render(); },
});

// ---------- match ----------

// Matches saved before Cricket was added don't name their game: they're X01.
const isCricket = (config = match.config) => config.game === 'cricket';
const replayMatch = (m) => (isCricket(m.config) ? replayCricket(m) : replay(m));
const gameName = (config) => (isCricket(config) ? 'Cricket' : config.start);
const byDart = () => isCricket() || prefs.mode === 'darts';
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function startMatch(config) {
  match = { id: newId(), createdAt: new Date().toISOString(), config, visits: [] };
  openMatch();
  keep();
}

function openMatch() {
  state = replayMatch(match);
  screen = 'play';
  notice = null;
  alarm = null;
  legWon = null;
  leaving = false;
  clearEntry();
  keepAwake();
  render();
}

function keep() {
  if (state.winner === null) {
    store.removeFinished(match.id); // an undo can reopen a finished match
    store.saveCurrent(match);
  } else {
    store.saveFinished(match);
    store.saveCurrent(null);
  }
}

function clearEntry() {
  entry = '';
  darts = [];
  multiplier = 1;
  finishing = null;
}

const current = () => state.players[state.turn];

function submit(visit) {
  if (state.winner !== null) return;
  if (isCricket()) return submitCricket(visit);
  const { doubleOut } = match.config;
  const p = current();
  const result = scoreVisit(p.left, doubleOut, visit);
  if (result.error) {
    clearEntry();
    return reject(visit.total > 180 ? 'Over 180' : `Not ${visit.total}`, result.error);
  }
  // A typed or spoken total doesn't say which dart finished, so ask, unless only the third could have.
  if (result.finished && !visit.darts && !visit.dartsUsed && checkout(p.left, doubleOut).length < 3) {
    clearEntry();
    finishing = visit.total;
    return tell('How many darts to finish?', 'ask', 'How many darts?');
  }

  listener.cancel();
  match.visits.push(visit);
  state = replayMatch(match);
  clearEntry();
  keep();
  vibrate(result.bust ? 'warning' : 'tap');

  if (state.winner !== null) return tell('', null, `Game shot, and the match, ${p.name}!`);
  if (result.finished) return tellLeg(p);
  const next = current();
  const need = checkout(next.left, doubleOut) ? ` ${next.name}, you require ${next.left}.` : '';
  tell(`${p.name}: ${result.bust ? 'Bust' : result.scored}`, result.bust ? 'bad' : 'good',
    `${result.bust ? 'Bust' : result.scored || 'No score'}.${need}`);
}

function submitCricket(visit) {
  if (visit.total !== undefined) return reject('Say each dart', `Heard “${visit.total}”. Cricket needs every dart, like “treble twenty, nineteen, miss”.`);
  const p = current();
  const thrown = visit.darts ?? []; // "no score" is three misses
  listener.cancel();
  match.visits.push({ darts: thrown });
  state = replayMatch(match);
  clearEntry();
  keep();
  vibrate('tap');

  const { marks, points, finished } = state.lastResult;
  if (state.winner !== null) return tell('', null, `Game shot, and the match, ${p.name}!`);
  if (finished) return tellLeg(p);
  const result = marks ? `${count(marks, 'mark')}${points ? `, ${count(points, 'point')}` : ''}` : 'No marks';
  tell(`${p.name}: ${result}`, marks ? 'good' : 'quiet', `${result}. ${current().name} to throw.`);
}

function addDarts(more) {
  if (state.winner !== null) return;
  if (isCricket()) {
    for (const d of more) {
      darts.push(d);
      if (darts.length === 3 || replayCricket(match, darts).wonLeg) return submit({ darts: [...darts] });
    }
    return render();
  }
  const { doubleOut } = match.config;
  for (const d of more) {
    darts.push(d);
    const r = scoreVisit(current().left, doubleOut, { darts });
    if (r.bust || r.finished || darts.length === 3) return submit({ darts: [...darts] });
  }
  multiplier = 1;
  render();
}

// A tap on someone's score makes it their turn. What's been entered so far moves with it, if it can.
function pickPlayer(index) {
  if (index === state.turn || state.winner !== null) return;
  listener.cancel();
  match.visits = pickTurn(match.visits, index, (visits) => replayMatch({ ...match, visits }).turn);
  state = replayMatch(match);
  finishing = null;
  if (darts.length) {
    const r = isCricket() ? { finished: replayCricket(match, darts).wonLeg } : scoreVisit(current().left, match.config.doubleOut, { darts });
    if (r.error || r.bust || r.finished) darts = [];
  }
  keep();
  vibrate('tap');
  const { name, left } = current();
  tell(`${name} to throw`, 'good', `${name}${!isCricket() && checkout(left, match.config.doubleOut) ? `, you require ${left}` : ' to throw'}.`);
}

function undo() {
  // The score in the message never went in, so there's nothing of it to undo.
  if (alarm) return clearAlarm();
  if (finishing !== null || entry) { clearEntry(); notice = null; return render(); }
  if (darts.length) { darts.pop(); return render(); }
  if (!match.visits.length) return;
  listener.cancel();
  match.visits.pop();
  state = replayMatch(match);
  keep();
  tell(`Undone. ${current().name} to throw again`, 'good', `Undone. ${current().name} to throw.`);
}

// Something wasn't scored: say so loudly enough to notice from the oche.
function reject(title, detail) {
  legWon = null;
  alarm = { title, detail };
  notice = null;
  clearTimeout(alarmTimer);
  alarmTimer = setTimeout(clearAlarm, 8000);
  render();
  readyBing();
  buzz();
  vibrate('error');
}
function clearAlarm() {
  clearTimeout(alarmTimer);
  alarm = null;
  legWon = null;
  app.querySelector('.alarm')?.remove(); // not a redraw: that could swallow a tap
}

// A leg is won: large, and up until someone taps it or enters the next score.
function tellLeg({ name, legs }) { // as they were before the winning score
  tell('', null, `Game shot, ${name}. ${current().name} to throw first.`);
  legWon = { name, legs: legs + 1 };
  render();
}

function tell(text, tone, spoken) {
  alarm = null;
  legWon = null;
  notice = text ? { text, tone } : null;
  render();
  if (prefs.caller && spoken) say(spoken, prefs);
}

// ---------- voice ----------

function heard(texts) {
  if (screen !== 'play' || leaving) return render();
  if (!texts.length) return reject('Nothing heard', 'Hold the button down while you speak, then let go.');
  const command = parseAlternatives(texts, { dartMode: byDart() });
  if (finishing !== null && !['undo', 'correct', 'bust'].includes(command?.type)) {
    const n = texts.map(parseDartCount).find(Boolean);
    const least = checkout(current().left, match.config.doubleOut).length;
    if (n >= least) return answerFinish(n);
    return reject('How many darts?', n ? `${finishing} takes at least ${least} darts. Say ${least === 3 ? 'three' : 'two or three'}.`
      : `Heard “${texts[0]}”. Say one, two or three.`);
  }
  if (!command) {
    const big = !isCricket() && tooBig(texts);
    return big ? reject('Over 180', `Heard “${big}”. The most three darts can score is 180.`)
      : reject('Not a score', `Heard “${texts[0]}”.`);
  }
  run(command);
}

function run(command) {
  if (command.type === 'undo') return undo();
  if (state.winner !== null) return render();
  if (command.type === 'correct') {
    const before = [...match.visits];
    if (finishing === null && !darts.length) {
      while (match.visits.at(-1)?.turn !== undefined) match.visits.pop(); // it's the last score that was wrong
      match.visits.pop();
    }
    state = replayMatch(match);
    clearEntry();
    run(command.then);
    if (alarm) { // the new score was turned down, so the old one stands
      match.visits = before;
      state = replayMatch(match);
      render();
    }
    return keep();
  }
  if (command.type === 'bust') return submit({ bust: true });
  if (command.type === 'enter') return enter();
  if (command.type === 'total') return submit({ total: command.total });
  // Fewer than three darts: show them, and wait for the rest.
  if (!byDart()) { clearEntry(); setPref('mode', 'darts'); }
  finishing = null;
  addDarts(command.darts);
}

// Push to talk: listens while the button is held, and letting go enters the score.
function pressMic(button) {
  const problem = voiceProblem();
  if (problem) { notice = { text: problem, tone: 'bad' }; return render(); }
  notice = null;
  interim = '';
  clearAlarm();
  hush();
  // A redraw can replace the button mid-hold; the finger lifting is then only
  // reported to the old one, so listen there as well as on the window.
  for (const type of ['touchend', 'touchcancel']) button.addEventListener(type, releaseMic, { once: true });
  listener.press();
}
function releaseMic() {
  if (!['wait', 'open', 'hearing'].includes(listener.state)) return;
  readyBing(); // phones allow sound from a finger lifting, not from it landing
  listener.release();
}

// ---------- actions ----------

function enter() {
  if (isCricket()) return submit({ darts: [...darts] });
  if (darts.length) return submit({ darts: [...darts] });
  if (entry) return submit({ total: Number(entry) });
}

function answerFinish(n) {
  const total = finishing;
  if (n < checkout(current().left, match.config.doubleOut).length) return;
  submit({ total, dartsUsed: n });
}

function setPref(key, value) {
  prefs[key] = value;
  store.saveSettings({ prefs, setup });
}

const actions = {
  start: () => {
    const players = setup.players.map((_, i) => nameOf(setup.players, i));
    store.saveSettings({ prefs, setup });
    const { game, start, doubleOut, legsToWin } = setup;
    startMatch(game === 'cricket' ? { game, legsToWin, players } : { game, start, doubleOut, legsToWin, players });
  },
  resume: () => openMatch(),
  set: (v, el) => { setup[el.dataset.key] = JSON.parse(v); render(); },
  game: (v) => { setup.game = v === 'cricket' ? v : 'x01'; if (v !== 'cricket') setup.start = Number(v); screen = 'setup'; render(); scrollTo(0, 0); },
  legs: (v) => { setup.legsToWin = Math.min(15, Math.max(1, setup.legsToWin + Number(v))); render(); },
  addPlayer: () => { setup.players.push(''); render(); app.querySelectorAll('.names input')[setup.players.length - 1].focus(); },
  removePlayer: (v) => { setup.players.splice(Number(v), 1); render(); },
  history: async () => { history = await store.getHistory(); screen = 'history'; render(); },
  turn: (v) => pickPlayer(Number(v)),
  about: () => { screen = 'about'; render(); scrollTo(0, 0); },
  callerScreen: () => { screen = 'caller'; render(); scrollTo(0, 0); },
  voice: (v) => { setPref('voice', v); render(); trySound(); },
  rate: (v) => { setPref('rate', Number(v)); render(); trySound(); },
  home: () => goHome(),
  leave: () => { leaving = true; render(); },
  stay: () => { leaving = false; render(); },
  abandon: () => { store.saveCurrent(null); match = null; goHome(); },
  rematch: () => {
    // Whoever threw second last time throws first.
    const [first, ...rest] = match.config.players;
    startMatch({ ...match.config, players: [...rest, first] });
  },
  digit: (v) => {
    const next = String(Number(entry + v));
    if (Number(next) <= 180) { entry = next; notice = null; }
    render();
  },
  back: () => { if (darts.length) darts.pop(); else entry = entry.slice(0, -1); render(); },
  bust: () => submit({ bust: true }),
  enter,
  mult: (v) => { multiplier = multiplier === Number(v) ? 1 : Number(v); render(); },
  dart: (v) => { notice = null; addDarts([{ m: multiplier, n: Number(v) }]); },
  hit: (v) => { notice = null; const [m, n] = v.split(',').map(Number); addDarts([{ m, n }]); },
  bull: (v) => { notice = null; addDarts([{ m: Number(v), n: 25 }]); },
  miss: () => { notice = null; addDarts([{ m: 0, n: 0 }]); },
  finish: (v) => answerFinish(Number(v)),
  undo,
  clearAlarm,
  mode: (v) => { if (prefs.mode !== v) { clearEntry(); setPref('mode', v); } render(); },
  caller: () => { setPref('caller', !prefs.caller); if (!prefs.caller) hush(); render(); },
};

const trySound = () => say('180! Paul, you require 121.'.replace('Paul', nameOf(setup.players, 0)), prefs);

function goHome() {
  screen = 'home'; // first: stopping the microphone redraws the screen
  leaving = false;
  listener.cancel();
  hush();
  phone?.awake({ on: false });
  wakeLock?.release().catch(() => {});
  wakeLock = null;
  if (state?.winner != null) match = null;
  render();
}

app.addEventListener('click', (e) => {
  const el = e.target.closest('[data-do]');
  if (el && !el.disabled) actions[el.dataset.do](el.dataset.v, el);
});
app.addEventListener('input', (e) => {
  if (e.target.dataset.player) setup.players[Number(e.target.dataset.player)] = e.target.value;
});
// Hidden: hold the portrait for four seconds.
const HOLD = 4000;
let landlady = null;
let holdTimer;
let owed = false; // held long enough, but the phone wouldn't play it until the finger lifted
app.addEventListener('pointerdown', (e) => {
  if (!e.target.closest('.portrait') || !e.isPrimary || e.button !== 0) return;
  landlady ??= new Audio(pub);
  landlady.load(); // ready by the time it's wanted
  clearTimeout(holdTimer);
  owed = false;
  holdTimer = setTimeout(() => {
    hush();
    vibrate('tap');
    landlady.play().catch(() => { owed = true; });
  }, HOLD);
});
for (const type of ['pointerup', 'pointercancel', 'blur']) {
  window.addEventListener(type, () => {
    clearTimeout(holdTimer);
    if (owed && type === 'pointerup') landlady.play().catch(() => {});
    owed = false;
  });
}

app.addEventListener('pointerdown', (e) => {
  const mic = e.target.closest('.mic');
  if (mic && e.button === 0) pressMic(mic);
});
for (const type of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(type, releaseMic);
app.addEventListener('contextmenu', (e) => { if (e.target.closest('.mic, .portrait')) e.preventDefault(); }); // Android's long press
app.addEventListener('keydown', (e) => {
  if (e.target.closest('.mic') && [' ', 'Enter'].includes(e.key)) { e.preventDefault(); if (!e.repeat) pressMic(e.target.closest('.mic')); }
});
app.addEventListener('keyup', (e) => { if ([' ', 'Enter'].includes(e.key)) releaseMic(); });
document.addEventListener('keydown', (e) => {
  if (screen !== 'play' || leaving || state.winner !== null || e.metaKey || e.ctrlKey) return;
  if (alarm || legWon !== null) clearAlarm();
  if (finishing !== null) { if (/^[123]$/.test(e.key)) answerFinish(Number(e.key)); return; }
  if (!byDart() && /^\d$/.test(e.key)) actions.digit(e.key);
  else if (e.key === 'Enter' && !e.target.closest('button')) enter();
  else if (e.key === 'Backspace') actions.back();
});

async function keepAwake() {
  if (screen !== 'play' || document.visibilityState !== 'visible') return;
  if (phone) return phone.awake({ on: true });
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* not available: the screen may dim */ }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') keepAwake();
  else listener.cancel(); // never listen from a pocket
});

// ---------- screens ----------

const ICON = {
  mic: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4"/></svg>',
  undo: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/></svg>',
  back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg>',
  del: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5h12v14H9l-7-7zM12 9l6 6M18 9l-6 6"/></svg>',
  sound: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9zM16.5 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11"/></svg>',
  muted: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9zM17 9l5 6M22 9l-5 6"/></svg>',
};

const choice = (key, options) => `<div class="choice">${options.map(([value, label]) =>
  `<button data-do="set" data-key="${key}" data-v='${JSON.stringify(value)}' aria-pressed="${setup[key] === value}">${label}</button>`).join('')}</div>`;

const GAMES = [[301, 'The quick one'], [501, 'The classic'], [701, 'The long one'], ['cricket', '15 to 20 and the bull']];

function homeScreen() {
  const resumable = match && state && state.winner === null;
  return `<div class="page home">
    <img class="splash" src="${splash}" alt="" width="1080" height="1440">
    <div class="portrait"></div>
    <h1 class="title">Frankies 501</h1>
    ${resumable ? `<button class="resume" data-do="resume"><b>Carry on: ${gameName(match.config)}</b><span>${state.players.map((p) => `${esc(p.name)} ${isCricket() ? p.score : p.left}`).join(' · ')}</span></button>` : ''}
    <div class="games">${GAMES.map(([game, line]) => `<button data-do="game" data-v="${game}"><b>${game === 'cricket' ? 'Cricket' : game}</b><span>${line}</span></button>`).join('')}</div>
    <div class="pair"><button class="plain" data-do="history">Past matches</button><small class="version">v${version}</small><button class="plain" data-do="callerScreen">Caller’s voice</button></div>
    <button class="plain fine" data-do="about">Privacy and disclaimer</button>
  </div>`;
}

function setupScreen() {
  return `<div class="page">
    <header class="bar"><button class="icon" data-do="home" aria-label="Choose another game">${ICON.back}</button><h1>${gameName(setup)}</h1></header>
    <section><h2>Players</h2>
      <div class="names">${setup.players.map((name, i) => `<div>
        <input data-player="${i}" value="${esc(name)}" placeholder="Player ${i + 1}" aria-label="Player ${i + 1} name" maxlength="16" autocomplete="off" autocapitalize="words" enterkeyhint="done">
        ${setup.players.length > 1 ? `<button data-do="removePlayer" data-v="${i}" aria-label="Remove player ${i + 1}">✕</button>` : ''}</div>`).join('')}</div>
      ${setup.players.length < MAX_PLAYERS ? '<button class="add" data-do="addPlayer">Add a player</button>' : ''}
    </section>
    ${setup.game === 'cricket' ? '<p class="rules">Hit 15 to 20 and the bull three times each to close them. Extra hits score points until everyone has closed that number. Close the lot without being behind on points to win.</p>'
    : `<section><h2>Finish on</h2>${choice('doubleOut', [[true, 'A double'], [false, 'Anything']])}</section>`}
    <section><h2>Legs to win</h2><div class="stepper">
      <button data-do="legs" data-v="-1" aria-label="Fewer legs" ${setup.legsToWin === 1 ? 'disabled' : ''}>−</button>
      <output>${setup.legsToWin}</output>
      <button data-do="legs" data-v="1" aria-label="More legs" ${setup.legsToWin === 15 ? 'disabled' : ''}>+</button></div></section>
    <div class="foot"><button class="primary" data-do="start">Game on</button></div>
  </div>`;
}

// Keep this true: if the app ever stores or sends anything new, say so here and change the date.
function aboutScreen() {
  return `<div class="page"><header class="bar"><button class="icon" data-do="home" aria-label="Back">${ICON.back}</button><h1>Privacy and disclaimer</h1></header>
    <div class="legal">
    <section><h2>Who it’s for</h2>
      <p>Frankies 501 is a private, non-commercial app, for use only by Frankie and Frankie’s guests. If you’ve come across it some other way, please don’t use it.</p></section>
    <section><h2>Privacy</h2>
      <ul>
      <li><b>Names, scores and settings</b> are saved only on this device. They aren’t sent to us or shared with anyone, though the device’s own backups may include them.</li>
      <li><b>Voice entry</b> uses the microphone only while you hold the button, and for a moment after you let go. ${phone ? 'Your iPhone turns speech into text itself where it can. Otherwise Apple does it, under Apple’s privacy policy.'
        : 'Your browser turns speech into text, and may send the sound to its maker, such as Apple or Google, under their privacy policy.'} The app doesn’t keep recordings. You can always type scores instead.</li>
      <li><b>No tracking:</b> there are no accounts, adverts, analytics or cookies.</li>
      ${phone ? '' : '<li><b>Hosting:</b> the website is hosted by GitHub, which may log visitors’ internet (IP) addresses, under its own privacy policy.</li>'}
      <li><b>To delete everything,</b> ${phone ? 'delete the app from this iPhone.' : 'clear this website’s data in your browser’s settings.'}</li>
      </ul></section>
    <section><h2>Disclaimer</h2>
      <p>The app is free and provided “as is”, with no warranty of any kind, express or implied. That includes any warranty that it’s accurate, reliable, always available or fit for a particular purpose.</p>
      <p>You use it at your own risk. As far as the law allows, whoever made or shared it isn’t responsible for any loss, damage, injury or dispute arising from its use, including wrong scores, lost matches or bets. Nothing here limits any responsibility that the law doesn’t allow to be limited.</p>
      <p>Darts are sharp. Play safely, and keep children and bystanders clear of the board.</p>
      <p>The app isn’t connected with or endorsed by any darts organisation, or by Apple, Google or GitHub.</p></section>
    <p class="rules">Last updated 31 December 2026</p></div></div>`;
}

function callerScreen() {
  const list = voices();
  const chosen = list.find((v) => v.voiceURI === prefs.voice) ?? list[0];
  return `<div class="page"><header class="bar"><button class="icon" data-do="home" aria-label="Back">${ICON.back}</button><h1>Caller’s voice</h1></header>
    <section><h2>Speed</h2><div class="choice">${[[0.85, 'Steady'], [1, 'Normal'], [1.15, 'Quick']].map(([rate, label]) =>
      `<button data-do="rate" data-v="${rate}" aria-pressed="${prefs.rate === rate}">${label}</button>`).join('')}</div></section>
    <section><h2>Tap a voice to hear it</h2>${list.length ? `<div class="voices">${list.map((v) => {
      const { name, detail } = describeVoice(v);
      return `<button data-do="voice" data-v="${esc(v.voiceURI)}" aria-pressed="${v === chosen}"><b>${esc(name)}</b><span>${detail}</span></button>`;
    }).join('')}</div>` : '<p class="empty">No voices yet. Give it a few seconds; if none appear, the phone’s own default is used.</p>'}</section>
    <p class="rules">These are the voices on this phone. On an iPhone you can download better ones in Settings, Accessibility, under the spoken content or read and speak section${phone ? ', then come back here to pick them' : '; whether Safari then offers them depends on the iPhone'}.</p>
  </div>`;
}

function historyScreen() {
  return `<div class="page"><header class="bar"><button class="icon" data-do="home" aria-label="Back">${ICON.back}</button><h1>Past matches</h1></header>
    ${history.length ? history.map((m) => {
    const s = replayMatch(m);
    return `<article><h2>${esc(s.players[s.winner].name)} won</h2>
      <p>${gameName(m.config)} · first to ${m.config.legsToWin} · ${new Date(m.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</p>${stats(s, m.config)}</article>`;
  }).join('') : '<p class="empty">Finished matches are kept here, on this phone.</p>'}</div>`;
}

const bestLeg = ['Best leg', (p) => (p.bestLeg ? `${p.bestLeg} darts` : '–')];
const X01_STATS = [['Legs', (p) => p.legs], ['Average', (p) => average(p).toFixed(1)], bestLeg, ['High finish', (p) => p.highFinish || '–'],
  ['Highest', (p) => p.highest], ['180s', (p) => p.ton80s], ['140+', (p) => p.ton40s], ['100+', (p) => p.tons]];
const CRICKET_STATS = [['Legs', (p) => p.legs], ['Marks a round', (p) => marksPerRound(p).toFixed(2)], ['Best round', (p) => count(p.bestRound, 'mark')], bestLeg];

const stats = (s, config) => `<div class="scroll"><table><thead><tr><th></th>${s.players.map((p) => `<th>${esc(p.name)}</th>`).join('')}</tr></thead><tbody>
  ${(isCricket(config) ? CRICKET_STATS : X01_STATS)
    .map(([label, f]) => `<tr><th>${label}</th>${s.players.map((p) => `<td>${f(p)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;

function wonScreen() {
  return `<div class="page won"><p class="shot">Game shot</p><h1>${esc(state.players[state.winner].name)} wins</h1>
    ${stats(state, match.config)}
    <div class="foot"><button class="primary" data-do="rematch">Rematch</button>
    <div class="pair"><button data-do="undo">Undo last score</button><button data-do="home">New match</button></div></div></div>`;
}

function statusLine() {
  if (interim) return `<p class="status listening">${esc(interim)}…</p>`;
  if (notice) return `<p class="status ${notice.tone}">${esc(notice.text)}</p>`;
  const mic = listener.state;
  if (mic === 'wait') return '<p class="status quiet">Opening the microphone…</p>';
  if (mic === 'checking') return '<p class="status quiet">Checking…</p>';
  if (mic) return `<p class="status listening">Listening. Say “${isCricket() ? 'T20, 19, miss' : byDart() ? 'T20, 5, 1' : 'one forty'}”, let go</p>`;
  return `<p class="status quiet">${esc(current().name)} to throw</p>`;
}

const MIC = {
  '': ['', 'Hold to speak'], wait: ['shut', 'Wait…'], open: ['open', 'Listening'], hearing: ['open hearing', 'Hearing you'], checking: ['shut', 'Checking…'],
};
const micState = () => MIC[listener.state][0];
const BARS = '<span class="bars" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>';
const micLabel = () => MIC[listener.state][1];

// The microphone comes and goes on its own, so it only touches its own parts:
// redrawing every key could swallow a tap that's under way.
function paintVoice() {
  const status = app.querySelector('.status');
  const mic = app.querySelector('.mic');
  if (!status || !mic || state.winner !== null) return;
  status.outerHTML = statusLine();
  app.querySelector('.play').className = `play ${micState()}`;
  mic.querySelector('span').textContent = micLabel();
}

const slots = () => `<div class="slots">${[0, 1, 2].map((i) => `<span class="${darts[i] ? 'in' : ''}">${darts[i] ? dartLabel(darts[i]) : ''}</span>`).join('')}</div>`;

const card = (q, i, score, small) => `<button class="card ${i === state.turn ? 'now' : ''}" data-do="turn" data-v="${i}" ${i === state.turn ? 'aria-current="true"' : ''}>
  <div class="who"><b>${esc(q.name)}</b><span aria-label="${q.legs} legs">${q.legs}</span></div><strong>${score}</strong><small>${small}</small></button>`;

// Each player's last four scores this leg and what each one left, newest at the bottom. With up to
// three players the columns sit under their cards, so the names aren't repeated.
const recentTable = () => `<table class="recent ${state.players.length > 4 ? 'many' : state.players.length > 3 ? '' : 'under'}"><caption>Last four scores, and what each left</caption>
  <thead><tr>${state.players.map((p, i) => `<th scope="col" class="${i === state.turn ? 'now' : ''}">${shortName(p.name, i)}</th>`).join('')}</tr></thead>
  <tbody>${[0, 1, 2, 3].map((row) => `<tr>${state.players.map((p) => `<td class="${row === p.recent.length - 1 ? 'newest' : ''}">${p.recent[row] ? `<div><span class="${p.recent[row].score === 'Bust' ? 'busted' : ''}">${p.recent[row].score}</span><b>${p.recent[row].left}</b></div>` : ''}</td>`).join('')}</tr>`).join('')}</tbody></table>`;

function x01Board() {
  const soFar = darts.reduce((sum, d) => sum + dartValue(d), 0);
  const route = checkout(current().left - soFar, match.config.doubleOut, 3 - darts.length);
  return `<div class="board n${state.players.length}">${state.players.map((q, i) => card(q, i, q.left - (i === state.turn ? soFar : 0),
    [byDart() && q.last !== null && state.players.length < 3 && `Last ${q.last}`, `Avg ${average(q).toFixed(1)}`].filter(Boolean).join(' · '))).join('')}</div>
    ${byDart() ? '' : recentTable()}
    <p class="route">${route ? route.map((d) => `<span>${dartLabel(d)}</span>`).join('') : ''}</p>
    <div class="entry" aria-live="polite">${BARS}${statusLine()}
      ${byDart() ? slots() : `<button class="bust" data-do="bust">Bust</button><output class="${entry ? '' : 'none'}">${entry || '0'}</output>`}</div>
    ${finishing !== null ? finishPad() : byDart() ? dartPad() : totalPad()}`;
}

// Cricket's scoreboard is also its keypad: each number's marks sit beside its buttons.
const MARKS = ['', '<path d="M19 5 5 19"/>', '<path d="M19 5 5 19M5 5l14 14"/>', '<path d="M17 7 7 17M7 7l10 10"/><circle cx="12" cy="12" r="10"/>'];
const shortName = (name, i) => (/^Player \d$/.test(name) ? `P${i + 1}` : esc([...name].slice(0, 3).join('')));

function cricketBoard() {
  const live = replayCricket(match, darts);
  const row = (n) => `<div class="target ${isDead(live, n) ? 'dead' : ''}">${live.players.map((q, i) => `<span class="mark ${i === live.turn ? 'now' : ''} ${q.marks[n] === 3 ? 'closed' : ''}"
      role="img" aria-label="${esc(q.name)}, ${n === 25 ? 'bull' : n}: ${q.marks[n] === 3 ? 'closed' : count(q.marks[n], 'mark')}"><svg viewBox="0 0 24 24" aria-hidden="true">${MARKS[q.marks[n]]}</svg></span>`).join('')}
    ${n === 25 ? '<button data-do="hit" data-v="1,25">25</button><button data-do="hit" data-v="2,25">Bull</button><button class="off" data-do="miss">Miss</button>'
    : [1, 2, 3].map((m) => `<button data-do="hit" data-v="${m},${n}">${['', '', 'D', 'T'][m]}${n}</button>`).join('')}</div>`;
  return `<div class="board points n${live.players.length}">${live.players.map((q, i) => card(q, i, q.score,
    `${q.last !== null && live.players.length < 3 ? `Last ${count(q.last, 'mark')} · ` : ''}${marksPerRound(q).toFixed(1)} a round`)).join('')}</div>
    <div class="entry" aria-live="polite">${BARS}${statusLine()}${slots()}</div>
    <div class="cricket" style="--players:${live.players.length}">
      <div class="target heads" aria-hidden="true">${live.players.map((q, i) => `<span class="${i === live.turn ? 'now' : ''}">${shortName(q.name, i)}</span>`).join('')}<i>Single</i><i>Double</i><i>Treble</i></div>
      ${TARGETS.map(row).join('')}</div>`;
}

function playScreen() {
  const { config } = match;
  const third = isCricket() ? `<button class="go" data-do="enter">${darts.length ? '<i>Enter</i>' : '<i>0</i><span>No score</span>'}</button>`
    : `<button data-do="mode" data-v="${byDart() ? 'total' : 'darts'}"><i>${byDart() ? '123' : 'T20'}</i><span>${byDart() ? 'By total' : 'By dart'}</span></button>`;
  return `<div class="play ${micState()}">
    <header class="bar">
      <button class="icon" data-do="leave" aria-label="Leave match">${ICON.back}</button>
      <p>${gameName(config)} · leg ${state.leg} · first to ${config.legsToWin}</p>
      <button class="icon" data-do="caller" aria-pressed="${prefs.caller}" aria-label="Caller voice">${prefs.caller ? ICON.sound : ICON.muted}</button>
    </header>
    ${isCricket() ? cricketBoard() : x01Board()}
    <footer>
      <button data-do="undo" ${match.visits.length || darts.length || entry || finishing !== null ? '' : 'disabled'}>${ICON.undo}<span>Undo</span></button>
      <button class="mic">${ICON.mic}<span>${micLabel()}</span></button>
      ${third}
    </footer>
    ${alarm ? `<button class="alarm" data-do="clearAlarm" role="alert"><b>${esc(alarm.title)}</b><span>${esc(alarm.detail)}</span>
      <em>Nothing was scored. Hold the button to say it again, or tap here to enter it by hand.</em></button>` : ''}
    ${legWon !== null ? `<button class="alarm won-leg ${Math.max(legWon.name.length, current().name.length) > 10 ? 'long' : ''}" data-do="clearAlarm" role="alert"><i>Game shot!</i><b>${esc(legWon.name)}<br>wins the leg</b>
      <span>${state.players.length > 2 ? `${legWon.legs} of ${match.config.legsToWin} legs` : state.players.map((p) => `${esc(p.name)} ${p.legs}`).join(' · ')}</span>
      <i class="next">Next leg</i><b>${esc(current().name)}<br>throws first</b><em>Tap to carry on</em></button>` : ''}
    ${leaving ? `<div class="sheet"><div role="dialog" aria-label="Leave match"><h2>Leave this match?</h2>
      <button class="primary" data-do="stay">Keep playing</button><button data-do="home">Leave, and carry on later</button><button class="danger" data-do="abandon">Abandon match</button></div></div>` : ''}
  </div>`;
}

const totalPad = () => `<div class="keys">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button data-do="digit" data-v="${n}">${n}</button>`).join('')}
  <button data-do="back" aria-label="Delete" ${entry ? '' : 'disabled'}>${ICON.del}</button><button data-do="digit" data-v="0">0</button>
  <button class="go" data-do="enter" ${entry ? '' : 'disabled'}>Enter</button></div>`;

const dartPad = () => `<div class="mults"><button data-do="mult" data-v="2" aria-pressed="${multiplier === 2}">Double</button><button data-do="mult" data-v="3" aria-pressed="${multiplier === 3}">Treble</button></div>
  <div class="numbers m${multiplier}">${Array.from({ length: 20 }, (_, i) => `<button data-do="dart" data-v="${i + 1}">${['', '', 'D', 'T'][multiplier]}${i + 1}</button>`).join('')}</div>
  <div class="extras"><button data-do="bull" data-v="1">25</button><button data-do="bull" data-v="2">Bull</button><button data-do="miss">Miss</button>
  <button class="go" data-do="enter" ${darts.length ? '' : 'disabled'}>Enter</button></div>`;

const finishPad = () => {
  const least = checkout(current().left, match.config.doubleOut).length;
  return `<div class="finish">${[1, 2, 3].map((n) => `<button data-do="finish" data-v="${n}" ${n < least ? 'disabled' : ''}><b>${n}</b>${n === 1 ? 'dart' : 'darts'}</button>`).join('')}</div>`;
};

function render() {
  app.innerHTML = screen === 'play' ? (state.winner !== null ? wonScreen() : playScreen()) : ({ home: homeScreen, setup: setupScreen, history: historyScreen, caller: callerScreen, about: aboutScreen })[screen]();
}

const saved = await store.getSettings();
setup = { ...setup, ...saved.setup };
prefs = { ...prefs, ...saved.prefs };
match = await store.getCurrent();
if (match) state = replayMatch(match);
render();
onVoices(() => { if (screen === 'caller') render(); }); // the list can arrive late
