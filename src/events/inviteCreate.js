'use strict';

const { Events } = require('discord.js');
const invites = require('../systems/invites');

module.exports = {
  name: Events.InviteCreate,
  async execute(client, invite) {
    await invites.handleInviteCreate(invite);
  },
};
