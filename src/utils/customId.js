'use strict';

/**
 * Format des identifiants de composants : domaine:action:arg1:arg2
 * Sans état en mémoire, ils restent valides après un redémarrage.
 */
function customId(domain, ...parts) {
  const id = [domain, ...parts].join(':');
  if (id.length > 100) {
    throw new Error(`customId trop long (${id.length}/100) : ${id}`);
  }
  return id;
}

function parseCustomId(id) {
  const [domain, ...parts] = String(id).split(':');
  return { domain, parts };
}

module.exports = { customId, parseCustomId };
