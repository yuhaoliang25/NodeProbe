#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { validateRequiredState, validateOptionalCache } = require('./lib/restored-state');

const requiredFiles = [
  'sources.json',
  'discovery-state.json',
  'source-evolution.json',
  'source-history.json',
  'source-reputation.json',
  'node-pool.json',
  'node-discovery-queue.json',
  'history.json',
  'stability.json',
  'stability-history.json',
];

for (const name of requiredFiles) {
  const file = path.join('data', name);
  if (!fs.existsSync(file)) {
    throw new Error('Required B2 persistent state is missing: ' + file + '. Refusing to continue with empty defaults.');
  }
  let value;
  try {
    value = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error('Required B2 persistent state is invalid JSON: ' + file + ': ' + error.message);
  }
  validateRequiredState(name, value);
  console.log('[state] restored and validated:', name);
}

// IP geolocation is a rebuildable cache, not authoritative memory. A missing
// or corrupt cache may be discarded and regenerated without resetting assets.
const cacheName = 'ip-geolocation.json';
const cacheFile = path.join('data', cacheName);
if (!fs.existsSync(cacheFile)) {
  console.warn('[state] optional cache missing; geolocation may need to be rebuilt:', cacheName);
} else {
  try {
    const value = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    validateOptionalCache(cacheName, value);
    console.log('[state] optional cache valid:', cacheName);
  } catch (error) {
    fs.unlinkSync(cacheFile);
    console.warn('[state] discarded invalid local cache; it can be rebuilt:', cacheName, error.message);
  }
}

console.log('[state] persistent restore integrity check passed.');
