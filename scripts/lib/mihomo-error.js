'use strict';

function lastUsefulLine(text) {
  return String(text || '').split(/\r?\n/).map(line => line.replace(/\u001b\[[0-9;]*m/g, '').trim())
    .filter(Boolean).slice(-3).join(' | ');
}

/**
 * Classify Mihomo's first useful diagnostic without assuming every error
 * identifies one proxy by numeric index.
 */
function classifyMihomoError(output) {
  const text = String(output || '');
  const indexed = text.match(/proxy\s+(\d+):\s*([^\r\n]+)/i);
  if (indexed) {
    return { type: 'proxy-index', index: Number(indexed[1]), message: indexed[2].trim() };
  }

  const duplicateProxy = text.match(/proxy\s+(.+?)\s+is the duplicate name/i);
  if (duplicateProxy) {
    return { type: 'duplicate-proxy-name', name: duplicateProxy[1].trim(), message: duplicateProxy[0] };
  }

  const duplicateGroup = text.match(/proxy group\s+(.+?)\s+is the duplicate name/i);
  if (duplicateGroup) {
    return { type: 'duplicate-proxy-group-name', name: duplicateGroup[1].trim(), message: duplicateGroup[0] };
  }

  const summary = lastUsefulLine(text);
  if (/configuration file .* test failed/i.test(text)) {
    return { type: 'configuration-level', message: summary };
  }
  return { type: 'unclassified', message: summary || 'No diagnostic output was returned' };
}

module.exports = { classifyMihomoError };
