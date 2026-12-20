'use strict';

const tails = new Map();

/**
 * Exécute `fn` en série pour une même clé (par exemple un identifiant de membre).
 * Évite les doublons lors d'événements simultanés au sein du processus.
 */
async function withLock(key, fn) {
  const previous = tails.get(key) ?? Promise.resolve();

  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const tail = previous.then(() => gate);
  tails.set(key, tail);

  await previous;
  try {
    return await fn();
  } finally {
    release();
    if (tails.get(key) === tail) tails.delete(key);
  }
}

module.exports = { withLock };
