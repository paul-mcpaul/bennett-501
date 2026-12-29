// Push to talk through the iPhone app, with a stand-in for the iPhone.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { createNativeListener, expected } from '../src/native.js';

mock.timers.enable({ apis: ['setTimeout', 'Date'] });
const settle = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
const pass = async (ms) => { mock.timers.tick(ms); await settle(); };

function setUp({ listen = async () => {}, finish = async () => ({ texts: ['140'] }) } = {}) {
  const on = {}; const log = [];
  const plugin = {
    addListener: (name, f) => { on[name] = f; },
    listen: () => { log.push('listen'); return listen(); },
    finish: () => { log.push('finish'); return finish(); },
    cancel: async () => { log.push('cancel'); },
  };
  const heard = []; const errors = []; const bings = []; const shown = [];
  const listener = createNativeListener(plugin, {
    onHeard: (t) => heard.push(t[0] ?? null), onInterim: (t) => shown.push(t), onChange() {},
    onError: (e) => errors.push(e), onClose: () => bings.push(1),
  });
  return { on, log, heard, errors, bings, shown, listener };
}

test('every hold gives one score and one bing', async () => {
  const { on, heard, bings, shown, listener } = setUp();
  for (let i = 0; i < 3; i++) {
    listener.press(); assert.equal(listener.state, 'wait'); await pass(400);
    assert.equal(listener.state, 'open');
    on.words({ texts: ['100'] }); assert.equal(listener.state, 'hearing');
    listener.release(); assert.equal(listener.state, 'checking'); await settle();
    assert.equal(listener.state, '');
  }
  assert.deepEqual(heard, ['140', '140', '140']);
  assert.equal(bings.length, 3); assert.equal(shown[0], '100');
});
test('letting go while iPhone asks for permission is not a missed score', async () => {
  const { heard, errors, listener } = setUp({ listen: () => new Promise(() => {}) });
  listener.press(); await pass(1000); listener.release(); await settle();
  assert.deepEqual([heard, errors, listener.state], [[], [], '']);
});
test('a blocked microphone says so once', async () => {
  const { heard, errors, listener } = setUp({ listen: () => Promise.reject(Object.assign(new Error('blocked'), { code: 'blocked' })) });
  listener.press(); await settle(); listener.release();
  assert.match(errors[0], /Settings/); assert.equal(errors.length, 1); assert.equal(heard.length, 0);
});
test('no final answer: uses the words already shown', async () => {
  const { on, heard, listener } = setUp({ finish: () => new Promise(() => {}) });
  listener.press(); await pass(400); on.words({ texts: ['60'] }); listener.release();
  await pass(2900); assert.equal(heard.length, 0); await pass(200); assert.deepEqual(heard, ['60']);
});
test('cut off mid-hold: listens again and keeps the first words', async () => {
  const { on, log, heard, listener } = setUp({ finish: async () => ({ texts: ['and forty'] }) });
  listener.press(); await pass(400); on.words({ texts: ['one hundred'] }); on.lost(); await settle();
  assert.equal(log.filter((l) => l === 'listen').length, 2);
  listener.release(); await settle(); assert.deepEqual(heard, ['one hundred and forty']);
});
test('a second press settles the first score, and its late answer is ignored', async () => {
  let answer; const { on, heard, listener } = setUp({ finish: () => new Promise((r) => { answer = r; }) });
  listener.press(); await pass(400); on.words({ texts: ['60'] }); listener.release(); listener.press();
  answer({ texts: ['16'] }); await settle();
  assert.deepEqual(heard, ['60']); assert.equal(listener.state, 'open');
});
test('cancel forgets the score', async () => {
  const { on, heard, listener } = setUp();
  listener.press(); await pass(400); on.words({ texts: ['60'] }); listener.cancel(); await pass(5000);
  assert.deepEqual(heard, []);
});
test('no more phrases than Apple allows', () => {
  for (const byDart of [true, false]) assert.ok(expected(byDart).length <= 100);
  assert.ok(expected(false).includes('one hundred and forty')); assert.ok(expected(true).includes('treble twenty'));
});
