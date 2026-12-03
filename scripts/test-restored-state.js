'use strict';

const assert = require('node:assert/strict');
const { parseRestoredJson, validateRequiredState, validateOptionalCache } = require('./lib/restored-state');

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

const queueJson = JSON.stringify({ version: 1, items: [{ endpointId: 'node-1' }] });
const validQueue = parseRestoredJson('node-discovery-queue.json', queueJson);
assert.equal(validQueue.repaired, false);
assert.deepEqual(validQueue.value.items, [{ endpointId: 'node-1' }]);

const legacyQueue = parseRestoredJson('node-discovery-queue.json', queueJson + String.raw`\\n`);
assert.equal(legacyQueue.repaired, true);
assert.deepEqual(legacyQueue.value.items, [{ endpointId: 'node-1' }]);
assert.equal(JSON.parse(legacyQueue.serialized).items[0].endpointId, 'node-1');
assert.throws(
  () => parseRestoredJson('node-pool.json', JSON.stringify({ nodes: [] }) + String.raw`\\n`),
  /Unexpected non-whitespace character/
);
assert.throws(
  () => parseRestoredJson('node-discovery-queue.json', queueJson + 'corrupt'),
  /Unexpected non-whitespace character/
);

console.log('Restored state validation tests passed.');
