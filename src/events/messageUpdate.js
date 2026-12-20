'use strict';

const { Events } = require('discord.js');
const antiLinks = require('../systems/antiLinks');

// Un lien ajouté après coup, en modifiant un message, est traité comme un nouveau message.
module.exports = {
  name: Events.MessageUpdate,
  async execute(client, oldMessage, newMessage) {
    if (oldMessage.content === newMessage.content) return;
    await antiLinks.handleMessage(client, newMessage);
  },
};
