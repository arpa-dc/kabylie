'use strict';

const { MessageFlags } = require('discord.js');
const repo = require('../../database/repositories/tickets');
const actions = require('./actions');
const panels = require('./panels');
const { notice } = require('../../utils/embeds');
const { UserError } = require('../../utils/errors');
const { assertAccess } = require('../../utils/permissions');
const logs = require('../logs');

module.exports = {
  name: 'tickets',

  components: {
    domain: 'ticket',

    async button(interaction, [action, arg], client) {
      switch (action) {
        case 'open': return actions.open(interaction, arg);
        case 'close': return actions.close(interaction);
        case 'reopen': return actions.reopen(interaction);
        case 'claim': return actions.claim(interaction);
        case 'unclaim': return actions.unclaim(interaction);
        case 'info': return actions.info(interaction);
        case 'transcript': return actions.sendTranscript(interaction);
        case 'delete': return actions.askDelete(interaction);
        case 'deleteconfirm': return actions.confirmDelete(interaction);
        case 'delpanel': {
          assertAccess(interaction, 'admin');
          const panel = await repo.getPanel(Number(arg));
          if (!panel) throw new UserError('Panneau introuvable.');
          if (panel.message_id && panel.channel_id) {
            const channel = await client.channels.fetch(panel.channel_id).catch(() => null);
            await channel?.messages?.delete(panel.message_id).catch(() => {});
          }
          await repo.deletePanel(panel.id);
          await logs.log(interaction.guild, { action: 'ticket_config', authorId: interaction.user.id, details: `Panneau #${panel.id} supprimé` });
          return interaction.update({ embeds: [notice(`Le panneau #${panel.id} a été supprimé.`)], components: [] });
        }
        default: throw new UserError("Ce composant n'est plus actif.");
      }
    },

    async select(interaction, [action]) {
      if (action !== 'add' && action !== 'remove') throw new UserError("Ce composant n'est plus actif.");
      return actions.changeMember(interaction, action);
    },

    async modal(interaction, [action, arg], client) {
      assertAccess(interaction, 'admin');
      const field = (id) => interaction.fields.getTextInputValue(id).trim();

      if (action === 'welcome') {
        const category = await repo.getCategory(Number(arg));
        if (!category) throw new UserError('Catégorie introuvable.');
        await repo.updateCategory(category.id, {
          welcome_title: field('title') || null,
          welcome_message: field('message') || null,
          close_message: field('close') || null,
        });
        await logs.log(interaction.guild, { action: 'ticket_config', authorId: interaction.user.id, details: `Messages de la catégorie « ${category.name} » modifiés` });
        return interaction.reply({ embeds: [notice('Les messages de la catégorie ont été enregistrés.')], flags: MessageFlags.Ephemeral });
      }

      if (action === 'paneltext') {
        const panel = await repo.getPanel(Number(arg));
        if (!panel) throw new UserError('Panneau introuvable.');
        await repo.updatePanel(panel.id, { title: field('title') || panel.title, description: field('description') || panel.description });
        await panels.refresh(client, panel.id);
        await logs.log(interaction.guild, { action: 'ticket_config', authorId: interaction.user.id, details: `Texte du panneau #${panel.id} modifié` });
        return interaction.reply({ embeds: [notice('Le texte du panneau a été enregistré.')], flags: MessageFlags.Ephemeral });
      }

      throw new UserError("Ce composant n'est plus actif.");
    },
  },
};
