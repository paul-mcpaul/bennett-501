import test from 'node:test';
import assert from 'node:assert/strict';
import { dartLabel } from '../src/engine.js';
import { parseAlternatives, parseDartCount, parseVoice, tooBig } from '../src/voice-parse.js';

const show = (c) => (!c ? null : c.type === 'total' ? c.total : c.type === 'darts' ? c.darts.map(dartLabel).join(' ') : c.type === 'correct' ? `correct ${show(c.then)}` : c.type);

const cases = {
  '26': 26, '140': 140, '180.': 180, 'twenty six': 26, 'Twenty-six': 26, 'sixty': 60, 'eighty five': 85,
  'one hundred and forty': 140, 'one hundred forty': 140, '1 hundred and 40': 140, 'a hundred': 100, 'one hundred': 100,
  'one forty': 140, '1 40': 140, 'one eighty': 180, 'one twenty one': 121, 'one oh one': 101,
  'ton': 100, 'ton forty': 140, 'ton and 80': 180, 'zero': 0,
  'treble 20 5 1': 'T20 5 1', 'triple twenty, triple twenty, double ten': 'T20 T20 D10', 'T20 T20 D20': 'T20 T20 D20',
  'treble20': 'T20', '20 5 1': '20 5 1', 'double sixteen': 'D16', 'double to': 'D2',
  'bull': 'Bull', 'bullseye': 'Bull', 'outer bull': '25', 'single bull': '25', 'miss miss double 8': 'Miss Miss D8',
  'bust': 'bust', 'no score': 'bust', 'undo': 'undo', 'next': 'enter',
  'correction sixty': 'correct 60', 'make that 85': 'correct 85',
  "it's 50": 50, 'and 40': null, 'and the 40': null, '50s': null,
  // ignored: not scores, impossible, or chat
  '': null, 'to': null, 'for': null, '181': null, '2051': null, 'treble 21': null, 'treble bull': null,
  'your round mate': null, 'two pints please mate': null, '20 20 20 20': null, 'correction': null,
};
for (const [heard, expected] of Object.entries(cases)) {
  test(`"${heard}" → ${expected}`, () => assert.equal(show(parseVoice(heard)), expected));
}

test('by-dart mode takes a small number as one dart', () => {
  assert.equal(show(parseVoice('20', { dartMode: true })), '20');
  assert.equal(parseVoice('20', { dartMode: true }).type, 'darts');
  assert.equal(parseVoice('60', { dartMode: true }).type, 'total');
});

test('falls through to a later guess that makes sense', () => {
  assert.equal(show(parseAlternatives(['sick steve', 'sixty']), {}), 60);
});

test('how many darts', () => {
  assert.equal(parseDartCount('two'), 2);
  assert.equal(parseDartCount('to darts'), 2);
  assert.equal(parseDartCount('3'), 3);
  assert.equal(parseDartCount('four'), null);
});

test('spots a number over 180', () => {
  assert.equal(tooBig(['181']), 181);
  assert.equal(tooBig(['score 240.']), 240);
  for (const t of ['180', 'sixty', 'your round mate', 'treble 200']) assert.equal(tooBig([t]), null, t);
});

test('by dart: splits numbers the phone has run together', () => {
  assert.equal(show(parseVoice('201918', { dartMode: true })), '20 19 18');
  assert.equal(show(parseVoice('treble 2019', { dartMode: true })), 'T20 19');
  assert.equal(parseVoice('201918'), null);
  assert.equal(parseVoice('2051', { dartMode: true }), null);
});
