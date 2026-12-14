import assert from 'node:assert/strict';
import { test } from 'node:test';
import { manifestProblem } from '../validate.mjs';

test('plugins can declare shared or isolated hosting', () => {
  for (const hosting of ['shared-v1', 'isolated-v1'])
    assert.equal(manifestProblem({ id: 'kit', coda: { hosting } }), null);
});

test('legacy manifests remain valid without a hosting declaration', () => {
  assert.equal(manifestProblem({ id: 'kit' }), null);
  assert.equal(manifestProblem({ id: 'kit', coda: { channels: ['stable'] } }), null);
});

test('hosting rejects unknown modes and self-declared permissions or identity', () => {
  assert.match(manifestProblem({ id: 'kit', coda: { hosting: 'shared-v2' } }), /coda\.hosting/);
  for (const extra of [{ permissions: ['use'] }, { hosted: true }])
    assert.match(manifestProblem({ id: 'kit', coda: { hosting: 'shared-v1', ...extra } }), /permissions|hosted/);
});
