'use strict';

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

const REQUIRED_VALIDATORS = {
  'sources.json': value => isRecord(value) && Array.isArray(value.sources),
  'discovery-state.json': value => isRecord(value),
  'source-evolution.json': value => isRecord(value) && Array.isArray(value.runs),
  'source-history.json': value => Array.isArray(value),
  'source-reputation.json': value => isRecord(value) && isRecord(value.sources),
  'node-pool.json': value => isRecord(value) && Array.isArray(value.nodes),
  'node-discovery-queue.json': value => isRecord(value) && Array.isArray(value.items),
  'history.json': value => Array.isArray(value),
  'stability.json': value => isRecord(value) && Array.isArray(value.results),
  'stability-history.json': value => Array.isArray(value),
};

function parseRestoredJson(name, raw) {
  try {
    return { value: JSON.parse(raw), repaired: false, serialized: raw };
  } catch (error) {
    // Older queue writers appended the two literal characters backslash+n
    // instead of a JSON whitespace newline. Repair only this known suffix;
    // never strip arbitrary trailing bytes from authoritative state.
    if (name !== 'node-discovery-queue.json' || !/(?:\\n)+$/.test(raw)) {
      throw error;
    }
    const repairedRaw = raw.replace(/(?:\\n)+$/, '');
    return {
      value: JSON.parse(repairedRaw),
      repaired: true,
      serialized: repairedRaw + '\n',
    };
  }
}

function validateRequiredState(name, value) {
  const validate = REQUIRED_VALIDATORS[name];
  if (!validate) throw new Error('No persistent-state schema registered for ' + name);
  if (!validate(value)) {
    throw new Error('Persistent state schema validation failed for ' + name);
  }
  return true;
}

function validateOptionalCache(name, value) {
  if (name !== 'ip-geolocation.json') {
    throw new Error('No optional-cache schema registered for ' + name);
  }
  if (!isRecord(value)) throw new Error('Optional cache must be a JSON object: ' + name);
  return true;
}

module.exports = { parseRestoredJson, validateRequiredState, validateOptionalCache };
