'use strict';

const assert = require('node:assert/strict');
const { classifyMihomoError } = require('./lib/mihomo-error');

assert.deepEqual(
  classifyMihomoError('proxy 17: vless 192.0.2.1:443 invalid uuid'),
  { type: 'proxy-index', index: 17, message: 'vless 192.0.2.1:443 invalid uuid' }
);
assert.equal(
  classifyMihomoError('level=error msg="proxy 🇩🇪 Germany #7 is the duplicate name"').type,
  'duplicate-proxy-name'
);
assert.equal(
  classifyMihomoError('level=error msg="proxy group PROXY is the duplicate name"').type,
  'duplicate-proxy-group-name'
);
assert.equal(
  classifyMihomoError('level=error msg="invalid top-level key"\nconfiguration file config.yaml test failed').type,
  'configuration-level'
);
assert.equal(classifyMihomoError('unexpected parser output').type, 'unclassified');

console.log('Mihomo error classification tests passed.');
