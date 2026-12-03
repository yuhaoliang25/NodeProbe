'use strict';

const assert = require('node:assert/strict');
const { ensureUniqueProxyNames } = require('./lib/proxy-names');

// Simulate independent candidate paths converging: an active node, a dead
// recheck with the same display name, and a later literal name that collides
// with the generated suffix of the dead recheck.
const candidates = [
  { name: '🇩🇪 Germany #7', 'endpoint-id': 'endpoint-111111' },
  { name: '🇩🇪 Germany #7', _id: 'endpoint-222222', status: 'dead-recheck' },
  { name: '🇩🇪 Germany #7-endpoint22', 'endpoint-id': 'endpoint-333333' },
  { name: '🇩🇪 Germany #7', 'endpoint-id': 'endpoint-111111' },
];

const first = ensureUniqueProxyNames(candidates);
const names = first.proxies.map(proxy => proxy.name);

assert.equal(new Set(names).size, names.length, 'all final proxy names must be unique');
assert.equal(first.collisions.length, 3, 'all duplicate display names and generated-suffix collisions must be reported');
assert.equal(names[0], '🇩🇪 Germany #7');
assert.equal(names[1], '🇩🇪 Germany #7-endpoint22');
assert.equal(names[2], '🇩🇪 Germany #7-endpoint22-endpoint33');
assert.equal(names[3], '🇩🇪 Germany #7-endpoint11');

// The same inputs must produce the same names; normalization must not mutate
// persistent source objects.
assert.deepEqual(
  first.proxies.map(proxy => proxy.name),
  ensureUniqueProxyNames(candidates).proxies.map(proxy => proxy.name)
);
assert.equal(candidates[1].name, '🇩🇪 Germany #7');

console.log('Proxy name uniqueness tests passed.');
