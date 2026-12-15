import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkRelease } from '../scripts/check-release.mjs';

const candidate = {
  version: '0.13.0', plugin: '0.13.0', latest: '0.12.0', versions: ['0.12.0'],
  sha: 'abc', master: 'abc', tags: '', integrity: 'sha512-test', dry: 'true',
};

test('a dry run requires matching manifests and an unused higher version', () => {
  assert.doesNotThrow(() => checkRelease(candidate));
  for (const invalid of [
    { plugin: '0.12.0' }, { versions: ['0.12.0', '0.13.0'] }, { latest: '0.14.0', versions: ['0.14.0'] },
    { latest: '' }, { versions: null }, { versions: [] }, { tags: 'existing tag' },
  ]) assert.throws(() => checkRelease({ ...candidate, ...invalid }));
});

test('production requires the rehearsed SHA and integrity and current master', () => {
  const live = { ...candidate, dry: 'false', expectedSha: 'abc', expectedIntegrity: 'sha512-test' };
  assert.doesNotThrow(() => checkRelease(live));
  for (const invalid of [
    { expectedSha: '' }, { expectedIntegrity: '' }, { master: 'other' },
    { integrity: 'other' }, { sha: 'other' }, { dry: undefined },
  ]) assert.throws(() => checkRelease({ ...live, ...invalid }));
});
