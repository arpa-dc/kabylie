'use strict';

const { Events } = require('discord.js');
const boosterRoles = require('../systems/boosterRoles');
const invites = require('../systems/invites');

module.exports = {
  name: Events.GuildMemberRemove,
  async execute(client, member) {
    await invites.handleLeave(member);
    await boosterRoles.handleMemberLeft(member);
  },
};
