import test from 'node:test';
import assert from 'node:assert/strict';
import { nextVersion } from '../scripts/next-version.js';

test('the first push keeps the starting version', () => assert.equal(nextVersion('1.03', null), '1.03'));
test('each push adds 0.01', () => {
  assert.equal(nextVersion('1.03', '1.03'), '1.04');
  assert.equal(nextVersion('1.09', '1.09'), '1.10');
  assert.equal(nextVersion('1.99', '1.99'), '2.00');
});
test('trying again after a failed push does not add twice', () => assert.equal(nextVersion('1.04', '1.03'), '1.04'));
