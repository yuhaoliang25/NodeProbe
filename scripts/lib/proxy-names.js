'use strict';

/**
 * Give every proxy a deterministic, unique display name.
 *
 * Candidate lists are assembled from several independent paths (normal pool,
 * discovery, dead-node rechecks, and current-run retention). Uniqueness must
 * therefore be enforced after those paths converge, not only while each
 * source is ingested.
 */
function ensureUniqueProxyNames(proxies) {
  const used = new Set();
  const collisions = [];
  const normalized = proxies.map((proxy, index) => {
    const baseName = String(proxy?.name || proxy?.server || `proxy-${index + 1}`).trim()
      || `proxy-${index + 1}`;
    let name = baseName;

    if (used.has(name)) {
      const rawIdentity = proxy?.['endpoint-id'] || proxy?._id || '';
      const identity = String(rawIdentity).replace(/[^a-zA-Z0-9]/g, '').slice(0, 10)
        || String(index + 1);
      name = `${baseName}-${identity}`;
      let suffix = 2;
      while (used.has(name)) {
        name = `${baseName}-${identity}-${suffix}`;
        suffix += 1;
      }
      collisions.push({
        index,
        originalName: baseName,
        assignedName: name,
        identity: rawIdentity || null,
      });
    }

    used.add(name);
    return name === proxy?.name ? proxy : { ...proxy, name };
  });

  return { proxies: normalized, collisions };
}

module.exports = { ensureUniqueProxyNames };
