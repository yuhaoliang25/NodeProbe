'use strict';

const assert = require('node:assert/strict');
const { validateRequiredState, validateOptionalCache } = require('./lib/restored-state');

const valid = {
  'sources.json': { sources: [] },
  'discovery-state.json': { channels: {}, repos: {}, sources: {} },
  'source-evolution.json': { runs: [] },
  'source-history.json': [],
  'source-reputation.json': { sources: {} },
  'node-pool.json': { nodes: [] },
  'node-discovery-queue.json': { items: [] },
  'history.json': [],
  'stability.json': { results: [] },
  'stability-history.json': [],
};

for (const [name, value] of Object.entries(valid)) {
  assert.equal(validateRequiredState(name, value), true);
}

assert.throws(
  () => validateRequiredState('node-pool.json', { nodes: {} }),
  /schema validation failed/
);
assert.throws(
  () => validateRequiredState('source-history.json', { runs: [] }),
  /schema validation failed/
);
assert.throws(
  () => validateRequiredState('source-reputation.json', { sources: [] }),
  /schema validation failed/
);
assert.equal(validateOptionalCache('ip-geolocation.json', {}), true);
assert.throws(
  () => validateOptionalCache('ip-geolocation.json', []),
  /must be a JSON object/
);

console.log('Restored state validation tests passed.');
