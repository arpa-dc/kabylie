'use strict';

const repo = require('../../database/repositories/tickets');
const render = require('./render');
const { fetchMessage } = require('../../utils/panels');
const { UserError } = require('../../utils/errors');
const { assertBotPermissions } = require('../../utils/permissions');
const logger = require('../../utils/logger');

/** Publie le panneau, ou met à jour son message s'il existe encore. */
async function publish(client, panelId, channelOverrideId) {
  const panel = await repo.getPanel(panelId);
  if (!panel) throw new UserError('Panneau introuvable.');

  const channel = await client.channels.fetch(channelOverrideId ?? panel.channel_id).catch(() => null);
  if (!channel?.isTextBased() || !channel.guild) throw new UserError('Le salon du panneau est introuvable.');
  assertBotPermissions(channel, ['ViewChannel', 'SendMessages', 'EmbedLinks', 'ReadMessageHistory']);

  const payload = render.panelPayload(panel, await repo.listCategories(panelId));

  let message = null;
  if (panel.message_id && panel.channel_id === channel.id) message = await fetchMessage(channel, panel.message_id);

  if (message) {
    await message.edit(payload);
  } else {
    message = await channel.send(payload);
    // Salon changé : l'ancien message est retiré (sans bloquer si c'est impossible).
    if (panel.message_id && panel.channel_id && panel.channel_id !== channel.id) {
      const oldChannel = await client.channels.fetch(panel.channel_id).catch(() => null);
      const oldMessage = oldChannel ? await fetchMessage(oldChannel, panel.message_id).catch(() => null) : null;
      await oldMessage?.delete().catch(() => {});
    }
  }

  await repo.updatePanel(panelId, { channel_id: channel.id, message_id: message.id });
  return message;
}

/** Après une modification de catégorie : met à jour le panneau déjà publié, sans jamais faire échouer la commande. */
async function refresh(client, panelId) {
  try {
    const panel = await repo.getPanel(panelId);
    if (panel?.message_id) await publish(client, panelId);
  } catch (error) {
    logger.warn(`Panneau ${panelId} : actualisation impossible : ${error.message}`);
  }
}

module.exports = { publish, refresh };
