#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const directory = path.resolve('.github/workflows');
const files = fs.readdirSync(directory)
  .filter(name => /\.ya?ml$/i.test(name))
  .sort();

if (!files.length) throw new Error('No GitHub Actions workflow files found');

for (const name of files) {
  const file = path.join(directory, name);
  let document;
  try {
    document = yaml.load(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error('Invalid workflow YAML ' + name + ': ' + error.message);
  }
  if (!document || typeof document !== 'object' || Array.isArray(document)) {
    throw new Error('Workflow root must be a mapping: ' + name);
  }
  if (!Object.prototype.hasOwnProperty.call(document, 'on')) {
    throw new Error('Workflow is missing the GitHub Actions on: trigger: ' + name);
  }
  if (!document.jobs || typeof document.jobs !== 'object' || Array.isArray(document.jobs)) {
    throw new Error('Workflow is missing a jobs mapping: ' + name);
  }
  console.log('[workflow] YAML valid:', name, 'jobs=' + Object.keys(document.jobs).length);
}

console.log('[workflow] all GitHub Actions workflow files parsed successfully.');
