// Push to talk, including on phones whose speech recognition doesn't follow
// the rules. `quirk` picks the misbehaviour. Timings are from a real iPhone.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

mock.timers.enable({ apis: ['setTimeout', 'Date'] });
let quirk = '';
let mics = [];
let starts = 0;
class FakeRecognition {
  constructor() { mics.push(this); }
  start() {
    if (this.running) throw new Error('already started');
    this.running = true;
    this.last = null;
    starts++;
    if (quirk === 'second start hangs' && starts === 2) return;
    if (quirk === 'second start errors' && starts === 2) {
      setTimeout(() => { this.onerror?.({ error: 'audio-capture' }); this.end(); }, 20);
      return;
    }
    setTimeout(() => { if (this.running) { this.live = true; this.onstart?.(); } }, 5);
  }
  stop() {
    this.live = false;
    if (quirk === 'stop is ignored') return;
    setTimeout(() => { if (this.last && quirk !== 'no final words') this.result(this.last, true); this.end(); }, 300);
  }
  abort() { this.live = false; if (quirk !== 'stop is ignored') setTimeout(() => this.end(), 20); }
  end() { if (this.running) { this.running = this.live = false; this.onend?.(); } }
  result(text, isFinal) { this.onresult?.({ results: [Object.assign([{ transcript: text }], { isFinal })] }); }
  // What's shown runs behind what's been said: `shown` now, `text` when final.
  hear(text, shown = text) { this.last = text; this.result(shown, false); }
}
globalThis.window = { SpeechRecognition: FakeRecognition, isSecureContext: true };
const { createListener } = await import('../src/voice.js');

const pass = (ms) => { for (let t = 0; t < ms; t += 5) mock.timers.tick(5); };
const speak = (...args) => mics.findLast((m) => m.live)?.hear(...args);

function setUp(name = '') {
  quirk = name; mics = []; starts = 0;
  const heard = []; const errors = []; const bings = [];
  const listener = createListener({
    onHeard: (texts) => heard.push(texts[0] ?? null), onInterim() {}, onChange() {},
    onError: (e) => errors.push(e), onClose: () => bings.push(1),
  });
  return { heard, errors, bings, listener };
}

for (const name of ['', 'second start hangs', 'second start errors', 'stop is ignored', 'no final words']) {
  test(`every hold gives one score and one bing: ${name || 'normal phone'}`, () => {
    const { heard, errors, bings, listener } = setUp(name);
    for (const score of ['60', '100', '26', '140']) {
      listener.press(); pass(2500);
      assert.equal(listener.state, 'open');
      speak(score); pass(500);
      assert.equal(listener.state, 'hearing');
      listener.release(); pass(4000);
      assert.equal(listener.state, '');
    }
    assert.deepEqual(heard, ['60', '100', '26', '140']);
    assert.equal(bings.length, 4);
    assert.deepEqual(errors, []);
    pass(60000);
    assert.ok(mics.every((m) => !m.live), 'left open');
  });
}

test('waits for the final words, not the ones on screen when let go', () => {
  const { heard, listener } = setUp();
  listener.press(); pass(100);
  speak('46', '40'); listener.release(); pass(100);
  assert.deepEqual(heard, []);
  assert.equal(listener.state, 'checking');
  pass(1000);
  assert.deepEqual(heard, ['46']);
});

test('a pause while holding joins up', () => {
  const { heard, listener } = setUp();
  listener.press(); pass(100);
  const mic = mics[0];
  mic.result('treble 20', true); mic.last = null; pass(20); mic.end(); pass(500);
  speak('5 1'); listener.release(); pass(1000);
  assert.deepEqual(heard, ['treble 20 5 1']);
});

test('a quick tap hears nothing and closes', () => {
  const { heard, listener } = setUp();
  listener.press(); listener.release(); pass(2000);
  listener.press(); pass(50); listener.release(); pass(2000);
  assert.deepEqual(heard, [null, null]);
  assert.equal(listener.state, '');
});

test('pressing again straight away keeps both scores', () => {
  const { heard, listener } = setUp();
  listener.press(); pass(100); speak('60'); pass(300); listener.release(); pass(100);
  listener.press(); pass(1500); speak('45'); listener.release(); pass(3000);
  assert.deepEqual(heard, ['60', '45']);
});

test('cancel forgets, and a lost finger lift closes by itself', () => {
  const { heard, listener } = setUp();
  listener.press(); pass(100); speak('60'); listener.cancel(); pass(3000);
  assert.deepEqual(heard, []);
  listener.press(); pass(100); speak('60'); pass(25000);
  assert.deepEqual(heard, ['60']);
  assert.equal(listener.state, '');
});
