'use strict';

const env = require('../../config/env');
const repo = require('../../database/repositories/invites');
const { withLock } = require('../../utils/locks');
const logger = require('../../utils/logger');

// Dernier état connu de chaque invitation : code -> { uses, maxUses, inviterId }.
const cache = new Map();
const pendingRemoval = new Map();
let available = false;

function toEntry(invite) {
  return { uses: invite.uses ?? 0, maxUses: invite.maxUses ?? 0, inviterId: invite.inviter?.id ?? invite.inviterId ?? null };
}

function isAvailable() {
  return available;
}

/** Au démarrage : mémorise toutes les invitations (les arrivées pendant une coupure sont ainsi comptées dans le total). */
async function init(client) {
  const guild = client.guilds.cache.get(env.GUILD_ID);
  if (!guild) return;

  let invites;
  try {
    invites = await guild.invites.fetch();
  } catch (error) {
    available = false;
    logger.warn(`Invitations : suivi désactivé (${error.message}). Permission « Gérer le serveur » requise.`);
    return;
  }

  cache.clear();
  for (const invite of invites.values()) {
    const entry = toEntry(invite);
    cache.set(invite.code, entry);
    await repo.upsertCode({ guildId: guild.id, code: invite.code, inviterId: entry.inviterId, uses: entry.uses });
  }
  available = true;
  logger.info(`Invitations : ${cache.size} invitation(s) suivie(s)`);

  // La liste complète des membres sert à savoir qui est encore présent.
  await guild.members.fetch().catch((error) => logger.warn(`Invitations : liste des membres incomplète (${error.message})`));
}

async function handleInviteCreate(invite) {
  if (invite.guild?.id !== env.GUILD_ID) return;
  const entry = toEntry(invite);
  cache.set(invite.code, entry);
  await repo.upsertCode({ guildId: invite.guild.id, code: invite.code, inviterId: entry.inviterId, uses: entry.uses });
}

/** Une invitation à usage limité disparaît à sa dernière utilisation : on la garde un instant pour l'attribuer. */
function handleInviteDelete(invite) {
  if (invite.guild?.id !== env.GUILD_ID) return;
  clearTimeout(pendingRemoval.get(invite.code));
  const timer = setTimeout(() => {
    cache.delete(invite.code);
    pendingRemoval.delete(invite.code);
  }, 60_000);
  timer.unref();
  pendingRemoval.set(invite.code, timer);
}

/**
 * Détermine l'invitation utilisée par un nouvel arrivant : celle dont le compteur a augmenté
 * (ou qui a disparu à sa dernière utilisation). Les arrivées rapprochées sont traitées une par une.
 */
async function handleJoin(member) {
  const { guild } = member;
  if (guild.id !== env.GUILD_ID || member.user.bot) return;

  await withLock('invites:join', async () => {
    let inviterId = null;
    let code = null;

    if (available) {
      let invites = null;
      try {
        invites = await guild.invites.fetch();
      } catch (error) {
        logger.warn(`Invitations : lecture impossible à l'arrivée de ${member.id} (${error.message})`);
      }

      if (invites) {
        const seen = new Set();
        const candidates = [];

        for (const invite of invites.values()) {
          seen.add(invite.code);
          const previous = cache.get(invite.code)?.uses ?? 0;
          if ((invite.uses ?? 0) > previous) candidates.push({ code: invite.code, ...toEntry(invite), previous });
        }
        for (const [knownCode, known] of cache) {
          if (!seen.has(knownCode) && known.maxUses > 0 && known.uses + 1 >= known.maxUses) {
            candidates.push({ code: knownCode, ...known, previous: known.uses, deleted: true });
          }
        }

        const chosen = candidates[0];
        if (chosen) {
          inviterId = chosen.inviterId;
          code = chosen.code;
          // +1 seulement : si plusieurs arrivées ont eu lieu en même temps, le reste sera attribué aux événements suivants.
          const uses = chosen.previous + 1;
          cache.set(chosen.code, { uses, maxUses: chosen.maxUses, inviterId: chosen.inviterId });
          await repo.upsertCode({ guildId: guild.id, code: chosen.code, inviterId: chosen.inviterId, uses });
          if (chosen.deleted) cache.delete(chosen.code);
        }

        // Nouvelles invitations sans utilisation : on les mémorise.
        for (const invite of invites.values()) {
          if (!cache.has(invite.code) && (invite.uses ?? 0) === 0) cache.set(invite.code, toEntry(invite));
        }
      }
    }

    await repo.addJoin({ guildId: guild.id, memberId: member.id, inviterId, code });
  });
}

async function handleLeave(member) {
  if (member.guild.id !== env.GUILD_ID) return;
  await repo.markLeft(member.guild.id, member.id);
}

/** Statistiques d'un membre : total depuis toujours et invités encore présents. */
async function statsFor(guild, userId) {
  const { total, openMemberIds } = await repo.summary(guild.id, userId);

  if (guild.members.cache.size < guild.memberCount) await guild.members.fetch().catch(() => {});
  const stillHere = openMemberIds.filter((id) => guild.members.cache.has(id)).length;

  return { total, stillHere };
}

/** Pour les tests : remet le suivi à zéro. */
function reset() {
  cache.clear();
  for (const timer of pendingRemoval.values()) clearTimeout(timer);
  pendingRemoval.clear();
  available = false;
}

module.exports = {
  name: 'invites',
  isAvailable, handleInviteCreate, handleInviteDelete, handleJoin, handleLeave, statsFor, reset,
  async onReady(client) {
    await init(client);
  },
};
