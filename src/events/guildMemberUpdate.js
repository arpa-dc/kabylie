'use strict';

const { Events } = require('discord.js');
const boosterRoles = require('../systems/boosterRoles');

module.exports = {
  name: Events.GuildMemberUpdate,
  async execute(client, oldMember, newMember) {
    // oldMember partiel : l'état précédent est inconnu, la tâche de rattrapage prendra le relais.
    if (oldMember.partial) return;
    if (oldMember.premiumSince && !newMember.premiumSince) await boosterRoles.handleUnboost(newMember);
  },
};
