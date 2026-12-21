'use strict';

const fs = require('node:fs');
const path = require('node:path');
const logger = require('../utils/logger');
const router = require('../components/router');
const scheduler = require('../scheduler');

const SRC = path.join(__dirname, '..');
const COMMANDS_DIR = path.join(SRC, 'commands');
const EVENTS_DIR = path.join(SRC, 'events');
const SYSTEMS_DIR = path.join(SRC, 'systems');

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(full));
    else if (entry.name.endsWith('.js')) files.push(full);
  }
  return files;
}

/**
 * Charge et valide tous les modules de commandes (partagé avec scripts/deployCommands.js).
 * Si deux fichiers définissent la même commande, le bot démarre quand même : le fichier nommé comme la commande
 * (ex. unbl.js pour /unbl) est conservé, l'autre est ignoré et signalé dans les logs.
 */
function loadCommandModules() {
  const kept = new Map(); // nom de commande -> { mod, label, file }

  for (const file of walk(COMMANDS_DIR)) {
    const mod = require(file);
    const label = path.relative(SRC, file);

    if (!mod?.data || typeof mod.execute !== 'function') {
      throw new Error(`Commande invalide (data et execute requis) : ${label}`);
    }

    const name = mod.data.name;
    const previous = kept.get(name);
    if (!previous) {
      kept.set(name, { mod, label, file });
      continue;
    }

    const canonical = (entryFile) => path.basename(entryFile, '.js') === name;
    const replace = canonical(file) && !canonical(previous.file);
    const ignored = replace ? previous.label : label;
    const used = replace ? label : previous.label;
    logger.warn(`Commande en double : /${name} est définie dans ${previous.label} et dans ${label}. Fichier utilisé : ${used}. Fichier IGNORÉ (à supprimer) : ${ignored}`);
    if (replace) kept.set(name, { mod, label, file });
  }

  return [...kept.values()].map((entry) => entry.mod);
}

function loadCommands(client) {
  for (const mod of loadCommandModules()) client.commands.set(mod.data.name, mod);
  logger.info(`${client.commands.size} commande(s) chargée(s)`);
}

function loadEvents(client) {
  let count = 0;
  for (const file of walk(EVENTS_DIR)) {
    const event = require(file);
    if (!event?.name || typeof event.execute !== 'function') {
      throw new Error(`Événement invalide : ${path.relative(SRC, file)}`);
    }

    const listener = (...args) => {
      Promise.resolve(event.execute(client, ...args)).catch((error) =>
        logger.error(`Erreur dans l'événement ${event.name}`, error),
      );
    };
    if (event.once) client.once(event.name, listener);
    else client.on(event.name, listener);
    count += 1;
  }
  logger.info(`${count} événement(s) chargé(s)`);
}

/**
 * Un système est un dossier src/systems/<nom>/index.js qui exporte :
 *   { name, components?: { domain, button?, select?, modal?, blacklistable? },
 *     tasks?: [ { name, intervalMs, persistent?, run(client) } ],
 *     onReady?(client) }
 */
function loadSystems(client) {
  if (!fs.existsSync(SYSTEMS_DIR)) return;

  for (const entry of fs.readdirSync(SYSTEMS_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const indexFile = path.join(SYSTEMS_DIR, entry.name, 'index.js');
    if (!fs.existsSync(indexFile)) continue;

    const system = require(indexFile);
    if (system.components) router.register(system.components.domain, system.components);
    for (const task of system.tasks ?? []) scheduler.register(task);
    client.systems.push(system);
    logger.info(`Système chargé : ${system.name ?? entry.name}`);
  }
}

module.exports = { loadCommandModules, loadCommands, loadEvents, loadSystems };
