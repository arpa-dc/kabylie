'use strict';

const crypto = require('node:crypto');
const repo = require('../../database/repositories/giveaways');
const logs = require('../logs');
const { embed } = require('../../utils/embeds');
const { button, row } = require('../../utils/buttons');
const { customId } = require('../../utils/customId');
const { UserError } = require('../../utils/errors');
const { fetchMember, ts } = require('../../utils/discord');
const logger = require('../../utils/logger');

const refreshTimers = new Map();

function shuffle(items) {
  const array = [...items];
  for (let i = array.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    [array[i], array[j]] = [array[j], array[i]];
  }
  return array;
}

/** Message du giveaway selon son état (active, terminé, annulé). */
function buildPayload(giveaway, entryCount) {
  const winnerMentions = (giveaway.winners ?? []).map((id) => `<@${id}>`).join(', ');
  const end = `${ts(giveaway.ends_at, 'F')} (${ts(giveaway.ends_at, 'R')})`;

  if (giveaway.status === 'active') {
    return {
      embeds: [
        embed({
          title: giveaway.prize,
          description: giveaway.description || 'Cliquez sur le bouton pour participer.',
          fields: [
            { name: 'Gagnants', value: String(giveaway.winner_count), inline: true },
            { name: 'Participants', value: String(entryCount), inline: true },
            { name: 'Organisateur', value: `<@${giveaway.host_id}>`, inline: true },
            { name: 'Fin', value: end },
          ],
        }),
      ],
      components: [row(button({ id: customId('gw', 'join', giveaway.id), label: 'Participer' }))],
      allowedMentions: { parse: [] },
    };
  }

  const cancelled = giveaway.status === 'cancelled';
  return {
    embeds: [
      embed({
        title: giveaway.prize,
        description: cancelled ? 'Ce giveaway a été annulé.' : giveaway.description || 'Ce giveaway est terminé.',
        fields: cancelled
          ? [{ name: 'Participants', value: String(entryCount), inline: true }]
          : [
              { name: giveaway.winners?.length > 1 ? 'Gagnants' : 'Gagnant', value: winnerMentions || 'Aucun participant valide' },
              { name: 'Participants', value: String(entryCount), inline: true },
              { name: 'Fin', value: ts(giveaway.ends_at, 'F'), inline: true },
            ],
      }),
    ],
    components: [row(button({ id: customId('gw', 'none', giveaway.id), label: cancelled ? 'Annulé' : 'Terminé', disabled: true }))],
    allowedMentions: { parse: [] },
  };
}

async function fetchChannel(client, channelId) {
  return client.channels.cache.get(channelId) ?? (await client.channels.fetch(channelId).catch(() => null));
}

async function fetchGiveawayMessage(client, giveaway) {
  if (!giveaway.message_id) return null;
  const channel = await fetchChannel(client, giveaway.channel_id);
  if (!channel?.isTextBased()) return null;
  return channel.messages.fetch(giveaway.message_id).catch(() => null);
}

/** Met à jour l'embed du giveaway (compteur de participants, état). */
async function refresh(client, giveawayId) {
  const giveaway = await repo.getById(giveawayId);
  if (!giveaway) return;
  const message = await fetchGiveawayMessage(client, giveaway);
  if (!message) return;
  await message.edit(buildPayload(giveaway, await repo.countEntries(giveaway.id)));
}

/** Regroupe les mises à jour rapprochées pour ne pas dépasser les limites de débit de Discord. */
function scheduleRefresh(client, giveawayId) {
  if (refreshTimers.has(giveawayId)) return;
  const timer = setTimeout(() => {
    refreshTimers.delete(giveawayId);
    refresh(client, giveawayId).catch((error) => logger.warn(`Giveaway ${giveawayId} : actualisation impossible : ${error.message}`));
  }, 3000);
  refreshTimers.set(giveawayId, timer);
}

async function create(interaction, { channel, prize, description, winnerCount, durationMs }) {
  const giveaway = await repo.create({
    guildId: interaction.guildId,
    channelId: channel.id,
    hostId: interaction.user.id,
    prize,
    description,
    winnerCount,
    endsAt: new Date(Date.now() + durationMs),
  });

  try {
    const message = await channel.send(buildPayload(giveaway, 0));
    await repo.setMessage(giveaway.id, message.id);
    giveaway.message_id = message.id;
  } catch (error) {
    await repo.remove(giveaway.id);
    throw error;
  }

  await logs.log(interaction.guild, {
    action: 'giveaway_create',
    authorId: interaction.user.id,
    details: `#${giveaway.id} · ${prize} · ${winnerCount} gagnant(s) · salon <#${channel.id}>`,
  });
  return giveaway;
}

/** Tire au sort parmi les participants encore présents sur le serveur. */
async function drawWinners(guild, giveawayId, count, excludeIds = []) {
  const excluded = new Set(excludeIds);
  const candidates = shuffle((await repo.entries(giveawayId)).filter((id) => !excluded.has(id)));

  const winners = [];
  for (const userId of candidates) {
    if (winners.length >= count) break;
    const member = await fetchMember(guild, userId);
    if (member && !member.user.bot) winners.push(userId);
  }
  return winners;
}

async function announce(client, giveaway, winners, { reroll = false } = {}) {
  const channel = await fetchChannel(client, giveaway.channel_id);
  if (!channel?.isTextBased()) return;

  const mentions = winners.map((id) => `<@${id}>`).join(', ');
  const content =
    winners.length > 0
      ? `${reroll ? 'Nouveau tirage : ' : ''}Félicitations ${mentions} ! Vous remportez **${giveaway.prize}**.`
      : `Aucun participant valide pour **${giveaway.prize}**.`;

  await channel.send({
    content,
    allowedMentions: { users: winners },
    reply: giveaway.message_id ? { messageReference: giveaway.message_id, failIfNotExists: false } : undefined,
  });
}

/** Termine un giveaway déjà passé à l'état "ended" : tirage, mise à jour du message, annonce. */
async function finalize(client, giveaway) {
  const guild = client.guilds.cache.get(giveaway.guild_id);
  let winners = giveaway.winners ?? [];

  if (guild && winners.length === 0) {
    winners = await drawWinners(guild, giveaway.id, giveaway.winner_count);
    await repo.setWinners(giveaway.id, winners);
  }
  const current = { ...giveaway, winners };

  try {
    await refresh(client, giveaway.id);
    await announce(client, current, winners);
  } catch (error) {
    logger.warn(`Giveaway ${giveaway.id} : annonce incomplète : ${error.message}`);
  }
  await repo.markAnnounced(giveaway.id);

  if (guild) {
    await logs.log(guild, {
      action: 'giveaway_end',
      details: `#${giveaway.id} · ${giveaway.prize} · gagnants : ${winners.length ? winners.map((id) => `<@${id}>`).join(', ') : 'aucun'}`,
    });
  }
}

/** Termine un giveaway actif. Retourne false s'il n'était plus actif (déjà terminé par un autre appel). */
async function end(client, giveawayId) {
  const claimed = await repo.claimEnd(giveawayId);
  if (!claimed) return false;
  await finalize(client, claimed);
  return true;
}

async function cancel(client, interaction, giveawayId) {
  const claimed = await repo.claimCancel(giveawayId);
  if (!claimed) throw new UserError("Ce giveaway n'est plus actif.");
  await refresh(client, giveawayId).catch((error) => logger.warn(`Giveaway ${giveawayId} : ${error.message}`));
  await repo.markAnnounced(giveawayId);
  await logs.log(interaction.guild, {
    action: 'giveaway_cancel',
    authorId: interaction.user.id,
    details: `#${claimed.id} · ${claimed.prize}`,
  });
  return claimed;
}

async function reroll(client, interaction, giveaway, requestedCount) {
  if (giveaway.status !== 'ended') throw new UserError("Seul un giveaway terminé peut être relancé.");
  const count = requestedCount ?? giveaway.winner_count;

  const winners = await drawWinners(interaction.guild, giveaway.id, count, giveaway.winners ?? []);
  if (winners.length === 0) throw new UserError('Aucun autre participant valide à tirer au sort.');

  await repo.setWinners(giveaway.id, winners);
  const updated = { ...giveaway, winners };
  await refresh(client, giveaway.id).catch((error) => logger.warn(`Giveaway ${giveaway.id} : ${error.message}`));
  await announce(client, updated, winners, { reroll: true });

  await logs.log(interaction.guild, {
    action: 'giveaway_reroll',
    authorId: interaction.user.id,
    details: `#${giveaway.id} · ${giveaway.prize} · nouveaux gagnants : ${winners.map((id) => `<@${id}>`).join(', ')}`,
  });
  return winners;
}

/** Tâche planifiée : termine les giveaways arrivés à échéance et rattrape les annonces interrompues. */
async function processDue(client) {
  for (const id of await repo.dueIds()) {
    try {
      await end(client, id);
    } catch (error) {
      logger.error(`Fin du giveaway ${id} impossible`, error);
    }
  }
  for (const giveaway of await repo.pendingAnnouncements()) {
    try {
      await finalize(client, giveaway);
    } catch (error) {
      logger.error(`Annonce du giveaway ${giveaway.id} impossible`, error);
    }
  }
}

module.exports = { buildPayload, create, end, cancel, reroll, refresh, scheduleRefresh, processDue, drawWinners };
