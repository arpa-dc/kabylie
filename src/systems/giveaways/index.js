'use strict';

const { MessageFlags } = require('discord.js');
const repo = require('../../database/repositories/giveaways');
const service = require('./service');
const { notice } = require('../../utils/embeds');
const { button, row } = require('../../utils/buttons');
const { customId } = require('../../utils/customId');
const { UserError } = require('../../utils/errors');

async function loadActive(interaction, id) {
  const giveaway = await repo.get(Number(id), interaction.guildId);
  if (!giveaway || giveaway.status !== 'active' || new Date(giveaway.ends_at) <= new Date()) {
    throw new UserError('Ce giveaway est terminé.');
  }
  return giveaway;
}

module.exports = {
  name: 'giveaways',
  components: {
    domain: 'gw',
    blacklistable: true,

    async button(interaction, [action, id], client) {
      if (action === 'none') throw new UserError('Ce giveaway est terminé.');

      const giveaway = await loadActive(interaction, id);

      if (action === 'join') {
        const added = await repo.addEntry(giveaway.id, interaction.user.id);
        if (added) service.scheduleRefresh(client, giveaway.id);
        await interaction.reply({
          embeds: [notice(added ? 'Votre participation est enregistrée.' : 'Vous participez déjà à ce giveaway.')],
          components: [row(button({ id: customId('gw', 'leave', giveaway.id), label: 'Quitter le giveaway' }))],
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      if (action === 'leave') {
        const removed = await repo.removeEntry(giveaway.id, interaction.user.id);
        if (removed) service.scheduleRefresh(client, giveaway.id);
        await interaction.update({
          embeds: [notice(removed ? 'Votre participation a été retirée.' : "Vous ne participiez pas à ce giveaway.")],
          components: [],
        });
      }
    },
  },

  tasks: [{ name: 'giveaways-process', intervalMs: 15_000, run: service.processDue }],
};
