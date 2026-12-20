'use strict';

const { Events } = require('discord.js');
const invites = require('../systems/invites');

module.exports = {
  name: Events.GuildMemberAdd,
  async execute(client, member) {
    await invites.handleJoin(member);
  },
};
