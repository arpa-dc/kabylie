'use strict';

const crypto = require('node:crypto');
const express = require('express');
const env = require('./config/env');
const logger = require('./utils/logger');
const scheduler = require('./scheduler');

function safeEqual(a, b) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

/**
 * Serveur HTTP léger :
 *  - GET  /health        : contrôle de santé pour Render
 *  - POST /internal/tick : déclenche les tâches dues (appelé par le Cron Job, protégé par CRON_SECRET)
 */
function createServer(client) {
  const app = express();
  app.disable('x-powered-by');

  app.get('/', (_req, res) => res.status(200).send('kabylie-bot'));

  app.get('/health', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      discordReady: client.isReady(),
      uptimeSeconds: Math.round(process.uptime()),
    });
  });

  app.post('/internal/tick', async (req, res) => {
    if (!env.CRON_SECRET) return res.status(404).json({ error: 'not_found' });

    const provided = req.get('x-cron-secret') ?? '';
    if (!safeEqual(provided, env.CRON_SECRET)) return res.status(401).json({ error: 'unauthorized' });
    if (!client.isReady()) return res.status(503).json({ error: 'discord_not_ready' });

    try {
      const summary = await scheduler.runDue(client);
      return res.status(200).json({ ok: true, summary });
    } catch (error) {
      logger.error('Échec de /internal/tick', error);
      return res.status(500).json({ error: 'internal_error' });
    }
  });

  return app.listen(env.PORT, '0.0.0.0', () => logger.info(`Serveur HTTP en écoute sur le port ${env.PORT}`));
}

module.exports = { createServer };
