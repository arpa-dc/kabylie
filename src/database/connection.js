'use strict';

const { Pool } = require('pg');
const env = require('../config/env');
const logger = require('../utils/logger');

const pool = new Pool({
  connectionString: env.DATABASE_URL,
  ssl: env.DATABASE_SSL ? { rejectUnauthorized: false } : undefined,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
});

pool.on('error', (error) => logger.error('Erreur inattendue du pool PostgreSQL', error));

/** Requête paramétrée. Toujours utiliser $1, $2... : jamais de concaténation. */
async function query(text, params) {
  try {
    return await pool.query(text, params);
  } catch (error) {
    logger.error(`Erreur SQL (${error.code ?? 'inconnu'}) : ${error.message}`);
    throw error;
  }
}

async function transaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // La connexion est peut-être déjà perdue.
    }
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Verrou consultatif PostgreSQL non bloquant, partagé entre toutes les instances.
 * Retourne { acquired: false } si un autre processus détient déjà le verrou.
 */
async function withAdvisoryLock(key, fn) {
  const client = await pool.connect();
  let unlocked = true;
  try {
    const { rows } = await client.query('SELECT pg_try_advisory_lock(hashtext($1)) AS locked', [key]);
    if (!rows[0].locked) return { acquired: false };

    unlocked = false;
    try {
      return { acquired: true, value: await fn() };
    } finally {
      try {
        await client.query('SELECT pg_advisory_unlock(hashtext($1))', [key]);
        unlocked = true;
      } catch (error) {
        logger.error(`Impossible de libérer le verrou ${key}`, error);
      }
    }
  } finally {
    // Si le verrou n'a pas pu être libéré, la connexion est détruite pour le libérer.
    client.release(unlocked ? undefined : true);
  }
}

module.exports = { pool, query, transaction, withAdvisoryLock };
