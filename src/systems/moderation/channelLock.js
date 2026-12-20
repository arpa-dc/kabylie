'use strict';

const lockedChannels = require('../../database/repositories/lockedChannels');
const { ROLES } = require('../../config/constants');
const { UserError } = require('../../utils/errors');

// Seules ces permissions sont modifiées : le reste de la configuration du salon n'est jamais touché.
const LOCK_FLAGS = ['SendMessages', 'SendMessagesInThreads', 'CreatePublicThreads', 'CreatePrivateThreads'];
const STAFF_FLAGS = ['SendMessages', 'SendMessagesInThreads'];

function targetsOf(channel) {
  const { guild } = channel;
  const targets = [{ id: guild.id, object: guild.roles.everyone, mode: 'deny' }];
  const staffRole = guild.roles.cache.get(ROLES.TIMEOUT_MOD);
  if (staffRole) targets.push({ id: staffRole.id, object: staffRole, mode: 'allow' });
  if (guild.members.me) targets.push({ id: guild.members.me.id, object: guild.members.me, mode: 'allow' });
  return targets;
}

/** État tri-valué (true = autorisé, false = refusé, null = hérité) de chaque permission concernée. */
function snapshot(channel, id) {
  const overwrite = channel.permissionOverwrites.cache.get(id);
  const flags = {};
  for (const flag of LOCK_FLAGS) {
    if (!overwrite) flags[flag] = null;
    else if (overwrite.allow.has(flag)) flags[flag] = true;
    else if (overwrite.deny.has(flag)) flags[flag] = false;
    else flags[flag] = null;
  }
  return { existed: Boolean(overwrite), flags };
}

async function lock(channel, lockedBy) {
  const targets = targetsOf(channel);
  const previous = {};
  for (const target of targets) previous[target.id] = snapshot(channel, target.id);

  const saved = await lockedChannels.tryInsert({
    channelId: channel.id,
    guildId: channel.guild.id,
    previous,
    lockedBy,
  });
  if (!saved) throw new UserError('Ce salon est déjà verrouillé.');

  try {
    for (const target of targets) {
      const edit = {};
      if (target.mode === 'deny') for (const flag of LOCK_FLAGS) edit[flag] = false;
      else for (const flag of STAFF_FLAGS) edit[flag] = true;
      await channel.permissionOverwrites.edit(target.object, edit, { reason: 'Salon verrouillé' });
    }
  } catch (error) {
    await lockedChannels.remove(channel.id);
    await restore(channel, previous).catch(() => {});
    throw error;
  }
}

async function restore(channel, previous) {
  const { guild } = channel;
  for (const [id, saved] of Object.entries(previous)) {
    let object = null;
    if (id === guild.id) object = guild.roles.everyone;
    else if (id === guild.members.me?.id) object = guild.members.me;
    else object = guild.roles.cache.get(id) ?? guild.members.cache.get(id);
    if (!object) continue;

    await channel.permissionOverwrites.edit(object, saved.flags, { reason: 'Salon déverrouillé' });

    // Si l'overwrite n'existait pas avant le verrouillage et qu'il est maintenant vide, on le retire.
    if (!saved.existed) {
      const overwrite = channel.permissionOverwrites.cache.get(id);
      if (overwrite && overwrite.allow.bitfield === 0n && overwrite.deny.bitfield === 0n) {
        await overwrite.delete('Salon déverrouillé').catch(() => {});
      }
    }
  }
}

async function unlock(channel) {
  const row = await lockedChannels.get(channel.id);
  if (!row) throw new UserError("Ce salon n'a pas été verrouillé par le bot.");

  await restore(channel, row.previous_overwrite ?? {});
  await lockedChannels.remove(channel.id);
}

module.exports = { lock, unlock, snapshot, LOCK_FLAGS };
