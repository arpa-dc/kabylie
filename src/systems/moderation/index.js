'use strict';

const { assertAccess } = require('../../utils/permissions');
const { buildPage } = require('./blacklistView');

module.exports = {
  name: 'moderation',
  components: {
    domain: 'bl',
    async button(interaction, [action, page]) {
      assertAccess(interaction, 'admin');
      if (action !== 'page') return;
      await interaction.update(await buildPage(interaction.guildId, Number(page)));
    },
  },
};
