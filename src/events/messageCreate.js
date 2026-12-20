'use strict';

const { Events } = require('discord.js');
const antiLinks = require('../systems/antiLinks');

module.exports = {
  name: Events.MessageCreate,
  async execute(client, message) {
    await antiLinks.handleMessage(client, message);
  },
};
