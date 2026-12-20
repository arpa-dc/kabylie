'use strict';

const { Events } = require('discord.js');
const boosterRoles = require('../systems/boosterRoles');

module.exports = {
  name: Events.GuildMemberRemove,
  async execute(client, member) {
    await boosterRoles.handleMemberLeft(member);
  },
};
