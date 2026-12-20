'use strict';

const { Events } = require('discord.js');
const invites = require('../systems/invites');

module.exports = {
  name: Events.InviteDelete,
  async execute(client, invite) {
    invites.handleInviteDelete(invite);
  },
};
