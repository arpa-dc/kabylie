'use strict';

const env = require('./config/env');
const { Client, Collection, GatewayIntentBits } = require('discord.js');
const logger = require('./utils/logger');
const db = require('./database/connection');
const { migrate } = require('./database/migrate');
const loader = require('./handlers/loader');
const scheduler = require('./scheduler');
const { createServer } = require('./server');

// Le bot doit rester en ligne : on journalise sans interrompre le processus.
process.on('unhandledRejection', (reason) => logger.error('Promesse rejetée non gérée', reason));
process.on('uncaughtException', (error) => logger.error('Exception non gérée', error));

async function main() {
  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMembers, // privilégié
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent, // privilégié (anti-liens)
      GatewayIntentBits.GuildVoiceStates,
      GatewayIntentBits.GuildModeration,
      GatewayIntentBits.GuildInvites,
    ],
    allowedMentions: { parse: [], repliedUser: false },
  });
  client.commands = new Collection();
  client.systems = [];

  client.on('error', (error) => logger.error('Erreur du client Discord', error));
  client.on('warn', (message) => logger.warn(`Discord : ${message}`));
  client.on('shardDisconnect', (event, id) => logger.warn(`Shard ${id} déconnecté (code ${event.code})`));
  client.on('shardReconnecting', (id) => logger.info(`Shard ${id} : reconnexion en cours`));
  client.on('shardResume', (id) => logger.info(`Shard ${id} : connexion rétablie`));

  // Le serveur HTTP démarre en premier pour que Render détecte le port ouvert.
  const server = createServer(client);

  await migrate();
  loader.loadCommands(client);
  loader.loadEvents(client);
  loader.loadSystems(client);

  let stopping = false;
  async function shutdown(signal) {
    if (stopping) return;
    stopping = true;
    logger.info(`${signal} reçu : arrêt propre`);

    const force = setTimeout(() => process.exit(1), 10_000);
    force.unref();

    try {
      scheduler.stop();
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
      await client.destroy();
      await db.pool.end();
    } catch (error) {
      logger.error("Erreur pendant l'arrêt", error);
    }
    process.exit(0);
  }
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  await client.login(env.DISCORD_TOKEN);
}

main().catch((error) => {
  logger.error('Démarrage impossible', error);
  process.exit(1);
});
