'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { pool } = require('./connection');
const logger = require('../utils/logger');

const MIGRATIONS_DIR = path.join(__dirname, 'migrations');
const LOCK_KEY = 'kabylie:migrations';

/** Applique les migrations SQL manquantes, dans l'ordre, chacune dans une transaction. */
async function migrate() {
  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((file) => file.endsWith('.sql'))
    .sort();

  const client = await pool.connect();
  try {
    // Verrou bloquant : si deux instances démarrent ensemble, la seconde attend la première.
    await client.query('SELECT pg_advisory_lock(hashtext($1))', [LOCK_KEY]);

    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version    TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    const { rows } = await client.query('SELECT version FROM schema_migrations');
    const applied = new Set(rows.map((row) => row.version));

    for (const file of files) {
      if (applied.has(file)) continue;

      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file]);
        await client.query('COMMIT');
        logger.info(`Migration appliquée : ${file}`);
      } catch (error) {
        await client.query('ROLLBACK');
        throw new Error(`Échec de la migration ${file} : ${error.message}`);
      }
    }
  } finally {
    try {
      await client.query('SELECT pg_advisory_unlock(hashtext($1))', [LOCK_KEY]);
    } catch {
      // Le verrou disparaît de toute façon à la fermeture de la session.
    }
    client.release();
  }
}

if (require.main === module) {
  migrate()
    .then(() => pool.end())
    .then(() => logger.info('Base de données à jour.'))
    .catch((error) => {
      logger.error('Migration impossible', error);
      process.exit(1);
    });
}

module.exports = { migrate };
