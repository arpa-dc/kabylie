'use strict';

const db = require('../connection');

/** Messages permanents du bot (panneau de statistiques, panneau des boosters...). */
async function get(guildId, key) {
  const { rows } = await db.query(
    'SELECT channel_id, message_id FROM persistent_messages WHERE guild_id = $1 AND key = $2',
    [guildId, key],
  );
  return rows[0] ? { channelId: rows[0].channel_id, messageId: rows[0].message_id } : null;
}

async function set(guildId, key, channelId, messageId) {
  await db.query(
    `INSERT INTO persistent_messages (guild_id, key, channel_id, message_id)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (guild_id, key) DO UPDATE
       SET channel_id = EXCLUDED.channel_id, message_id = EXCLUDED.message_id, updated_at = NOW()`,
    [guildId, key, channelId, messageId],
  );
}

async function remove(guildId, key) {
  await db.query('DELETE FROM persistent_messages WHERE guild_id = $1 AND key = $2', [guildId, key]);
}

module.exports = { get, set, remove };
