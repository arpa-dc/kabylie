'use strict';

const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { embed } = require('../../utils/embeds');
const { UserError } = require('../../utils/errors');
const { truncate } = require('../../utils/discord');

const SOURCE = 'https://meme-api.com/gimme';

async function fetchMeme() {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const response = await fetch(SOURCE, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const meme = await response.json();
    // On écarte les contenus sensibles et les URL inattendues.
    if (!meme.nsfw && !meme.spoiler && /^https:\/\//.test(meme.url ?? '')) return meme;
  }
  return null;
}

module.exports = {
  blacklistable: true,
  data: new SlashCommandBuilder().setName('meme').setDescription('Affiche un meme aléatoire.').setContexts(InteractionContextType.Guild),

  async execute(interaction) {
    await interaction.deferReply();
    let meme;
    try {
      meme = await fetchMeme();
    } catch {
      throw new UserError('Le service de memes est indisponible pour le moment.');
    }
    if (!meme) throw new UserError('Aucun meme approprié trouvé. Réessayez.');

    await interaction.editReply({
      embeds: [embed({ title: truncate(meme.title ?? 'Meme', 256), image: meme.url, footer: `/kabylie · r/${meme.subreddit ?? 'memes'}` })],
    });
  },
};
