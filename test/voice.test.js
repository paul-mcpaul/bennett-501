// The microphone has to come back after every score, including on phones whose
// speech recognition doesn't follow the rules. `quirk` picks the misbehaviour.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

mock.timers.enable({ apis: ['setTimeout', 'Date'] });
let quirk = '';
let mics = [];
class FakeRecognition {
  constructor() { mics.push(this); this.running = false; }
  start() {
    if (this.running) throw new Error('already started');
    this.running = true;
    this.starts = (this.starts ?? 0) + 1;
    const nth = mics.reduce((n, m) => n + (m.starts ?? 0), 0);
    if (quirk === 'second start hangs' && nth === 2) return;
    if (quirk === 'second start errors' && nth === 2) {
      setTimeout(() => { this.onerror?.({ error: 'audio-capture' }); this.end(); }, 20);
      return;
    }
    if (quirk === 'one at a time' && mics.some((m) => m !== this && m.running)) return; // silently dead
    setTimeout(() => { if (this.running) { this.live = true; this.onstart?.(); } }, 20);
  }
  abort() {
    if (quirk === 'no end after abort' || !this.running) return;
    setTimeout(() => this.end(), quirk === 'one at a time' ? 400 : 20);
  }
  end() { if (this.running) { this.running = this.live = false; this.onend?.(); } }
  hear(text, isFinal = true) {
    this.onresult?.({ results: [Object.assign([{ transcript: text }], { isFinal })] });
    if (!isFinal) return;
    if (quirk === 'no end after result') this.live = false; // deaf, but never says so
    else setTimeout(() => this.end(), 20);
  }
}
globalThis.window = { SpeechRecognition: FakeRecognition, isSecureContext: true, speechSynthesis: {} };
globalThis.speechSynthesis = { cancel() {}, speak(u) { if (quirk !== 'speech never ends') setTimeout(() => u.onend(), 800); } };
globalThis.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
const { createListener, say } = await import('../src/voice.js');

const pass = (ms) => { for (let t = 0; t < ms; t += 10) mock.timers.tick(10); };
const speakTo = (text, isFinal) => mics.findLast((m) => m.live)?.hear(text, isFinal);

function setUp(name, caller) {
  quirk = name;
  mics = [];
  const heard = [];
  const errors = [];
  const bings = [];
  const listener = createListener({
    onHeard: (texts) => { heard.push(texts[0]); if (caller) say('a score', listener); },
    onClose: () => bings.push(1), onInterim() {}, onChange() {}, onError: (e) => errors.push(e),
  });
  listener.start();
  pass(200);
  return { heard, errors, bings, listener };
}

for (const caller of [true, false]) {
  for (const name of ['', 'no end after result', 'no end after abort', 'one at a time', 'second start hangs', 'second start errors', 'speech never ends']) {
    test(`hears every score: ${name || 'normal phone'}, caller ${caller ? 'on' : 'off'}`, () => {
      const { heard, errors, listener } = setUp(name, caller);
      for (const score of ['60', '100', '26', '140']) { speakTo(score); pass(9000); }
      assert.deepEqual(heard, ['60', '100', '26', '140']);
      assert.deepEqual(errors, []);
      listener.stop();
      pass(5000);
    });
  }
}

test('words that are never marked final still count, once', () => {
  const { heard, listener } = setUp('', false);
  speakTo('one', false); pass(300); speakTo('one forty', false);
  pass(4000);
  assert.deepEqual(heard, ['one forty']);
  speakTo('60'); pass(1000);
  assert.deepEqual(heard, ['one forty', '60']);
  listener.stop();
});

test('switched off means off', () => {
  const { listener } = setUp('', true);
  speakTo('60');
  listener.stop();
  pass(10000);
  assert.ok(mics.every((m) => !m.live));
  assert.equal(listener.on, false);
});

test('bings once each time it closes, not when a quiet session is renewed', () => {
  const { bings, listener } = setUp('', true);
  pass(70000);
  assert.equal(bings.length, 0);
  assert.equal(listener.live, true);
  speakTo('60'); pass(5000);
  assert.equal(bings.length, 1);
  listener.stop(); pass(3000);
  assert.equal(bings.length, 2);
});
