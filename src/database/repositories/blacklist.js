'use strict';

const db = require('../connection');

async function isBlacklisted(guildId, userId) {
  const { rowCount } = await db.query('SELECT 1 FROM blacklist WHERE guild_id = $1 AND user_id = $2', [guildId, userId]);
  return rowCount > 0;
}

/** Retourne l'entrée créée, ou null si le membre était déjà blacklisté. */
async function add({ guildId, userId, reason, authorId }) {
  const { rows } = await db.query(
    `INSERT INTO blacklist (guild_id, user_id, reason, author_id)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (guild_id, user_id) DO NOTHING
     RETURNING user_id, reason, author_id, created_at`,
    [guildId, userId, reason ?? null, authorId],
  );
  return rows[0] ?? null;
}

/** Retourne true si une entrée a été supprimée. */
async function remove(guildId, userId) {
  const { rowCount } = await db.query('DELETE FROM blacklist WHERE guild_id = $1 AND user_id = $2', [guildId, userId]);
  return rowCount > 0;
}

async function list(guildId, limit, offset) {
  const { rows } = await db.query(
    `SELECT user_id, reason, author_id, created_at
       FROM blacklist
      WHERE guild_id = $1
      ORDER BY created_at DESC
      LIMIT $2 OFFSET $3`,
    [guildId, limit, offset],
  );
  return rows;
}

async function count(guildId) {
  const { rows } = await db.query('SELECT COUNT(*)::int AS total FROM blacklist WHERE guild_id = $1', [guildId]);
  return rows[0].total;
}

module.exports = { isBlacklisted, add, remove, list, count };
