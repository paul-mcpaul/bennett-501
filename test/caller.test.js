import test from 'node:test';
import assert from 'node:assert/strict';
import { describeVoice, inWords, rankVoices, spellOut } from '../src/caller.js';

test('scores in words, the British way', () => {
  for (const [n, words] of Object.entries({ 0: 'zero', 7: 'seven', 26: 'twenty-six', 40: 'forty', 100: 'one hundred', 101: 'one hundred and one', 121: 'one hundred and twenty-one', 180: 'one hundred and eighty', 701: 'seven hundred and one' })) {
    assert.equal(inWords(Number(n)), words);
  }
  assert.equal(spellOut('140. Paul, you require 121.'), 'one hundred and forty. Paul, you require one hundred and twenty-one.');
});

const v = (name, lang = 'en-GB', voiceURI = name) => ({ name, lang, voiceURI });
test('best British voice first; robotic and foreign ones left out', () => {
  const ranked = rankVoices([v('Albert', 'en-US'), v('Eddy (English (UK))'), v('Samantha', 'en-US'), v('Thomas', 'fr-FR'), v('Daniel'),
    v('Karen', 'en-AU'), v('Serena (Premium)'), v('Arthur', 'en_GB', 'com.apple.voice.super-compact.en-GB.Arthur')]);
  assert.deepEqual(ranked.map((x) => x.name), ['Serena (Premium)', 'Daniel', 'Arthur', 'Karen', 'Samantha']);
  assert.deepEqual(describeVoice(ranked[0]), { name: 'Serena', detail: 'British, higher quality' });
});
test('a poor voice is better than none', () => {
  assert.equal(rankVoices([v('Eddy')]).length, 1);
  assert.deepEqual(rankVoices([]), []);
});

test('the same voice in two qualities is listed once, as the better one', () => {
  const ranked = rankVoices([v('Daniel', 'en-GB', 'com.apple.voice.super-compact.en-GB.Daniel'), v('Daniel', 'en-GB', 'com.apple.voice.compact.en-GB.Daniel')]);
  assert.deepEqual(ranked.map((x) => x.voiceURI), ['com.apple.voice.compact.en-GB.Daniel']);
});
