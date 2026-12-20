'use strict';

const { Events } = require('discord.js');
const env = require('../config/env');
const tickets = require('../database/repositories/tickets');
const tempVoice = require('../database/repositories/tempVoice');
const lockedChannels = require('../database/repositories/lockedChannels');

// Garde la base cohérente quand un salon est supprimé à la main.
module.exports = {
  name: Events.ChannelDelete,
  async execute(client, channel) {
    if (channel.guildId !== env.GUILD_ID) return;

    const ticket = await tickets.getByChannel(channel.id);
    if (ticket) await tickets.markDeleted(ticket.id);
    await tempVoice.remove(channel.id);
    await lockedChannels.remove(channel.id);
  },
};
