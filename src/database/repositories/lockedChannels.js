'use strict';

const db = require('../connection');

/** Retourne true si le verrouillage a été enregistré, false si le salon était déjà verrouillé. */
async function tryInsert({ channelId, guildId, previous, lockedBy }) {
  const { rowCount } = await db.query(
    `INSERT INTO locked_channels (channel_id, guild_id, previous_overwrite, locked_by)
     VALUES ($1, $2, $3::jsonb, $4)
     ON CONFLICT (channel_id) DO NOTHING`,
    [channelId, guildId, JSON.stringify(previous), lockedBy],
  );
  return rowCount > 0;
}

async function get(channelId) {
  const { rows } = await db.query('SELECT * FROM locked_channels WHERE channel_id = $1', [channelId]);
  return rows[0] ?? null;
}

async function remove(channelId) {
  await db.query('DELETE FROM locked_channels WHERE channel_id = $1', [channelId]);
}

module.exports = { tryInsert, get, remove };
