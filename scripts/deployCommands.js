'use strict';

// Enregistre les commandes slash sur le serveur /kabylie (mise à jour instantanée).
// Usage : npm run deploy:commands
process.env.DEPLOY_COMMANDS_ONLY = '1';

const { REST, Routes } = require('discord.js');
const env = require('../src/config/env');
const { loadCommandModules } = require('../src/handlers/loader');

async function main() {
  const body = loadCommandModules().map((mod) => mod.data.toJSON());
  const rest = new REST({ version: '10' }).setToken(env.DISCORD_TOKEN);

  console.log(`Enregistrement de ${body.length} commande(s) sur le serveur ${env.GUILD_ID}...`);
  const result = await rest.put(Routes.applicationGuildCommands(env.CLIENT_ID, env.GUILD_ID), { body });
  console.log(`Terminé : ${result.length} commande(s) enregistrée(s) :`);
  for (const command of result) console.log(` - /${command.name}`);
}

main().catch((error) => {
  console.error("Échec de l'enregistrement des commandes :", error);
  process.exit(1);
});
