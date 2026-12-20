'use strict';

const db = require('../connection');

async function insert({ guildId, action, authorId, targetId, reason, metadata }) {
  await db.query(
    `INSERT INTO action_logs (guild_id, action, author_id, target_id, reason, metadata)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
    [guildId, action, authorId ?? null, targetId ?? null, reason ?? null, JSON.stringify(metadata ?? {})],
  );
}

module.exports = { insert };
