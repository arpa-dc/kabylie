'use strict';

const { Events } = require('discord.js');
const manager = require('../systems/temporaryVoice/manager');

module.exports = {
  name: Events.VoiceStateUpdate,
  async execute(client, oldState, newState) {
    await manager.handleVoiceStateUpdate(client, oldState, newState);
  },
};
