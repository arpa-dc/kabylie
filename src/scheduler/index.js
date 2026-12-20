'use strict';

const db = require('../database/connection');
const logger = require('../utils/logger');

const FIVE_MINUTES = 5 * 60 * 1000;

const tasks = new Map();
const running = new Set();
const timers = [];

/**
 * Enregistre une tâche planifiée.
 *  - name        : identifiant unique (sert aussi de clé de verrou PostgreSQL)
 *  - intervalMs  : délai minimal entre deux exécutions
 *  - persistent  : true = l'échéance est conservée en base (survit aux redémarrages, ex. stats 48 h)
 *                  false = tâche légère exécutée à chaque passage (ex. fin des giveaways)
 *  - checkEveryMs: fréquence de vérification (par défaut min(intervalMs, 5 min))
 *  - run(client) : le travail à effectuer
 */
function register(task) {
  if (!task?.name || typeof task.run !== 'function' || !Number.isFinite(task.intervalMs)) {
    throw new Error('Tâche planifiée invalide');
  }
  if (tasks.has(task.name)) throw new Error(`Tâche planifiée déjà enregistrée : ${task.name}`);
  tasks.set(task.name, { persistent: false, ...task });
}

async function isDue(task) {
  if (!task.persistent) return true;
  const { rows } = await db.query('SELECT next_run_at FROM scheduled_tasks WHERE name = $1', [task.name]);
  return rows.length === 0 || new Date(rows[0].next_run_at) <= new Date();
}

async function markRun(task) {
  await db.query(
    `INSERT INTO scheduled_tasks (name, last_run_at, next_run_at)
     VALUES ($1, NOW(), NOW() + make_interval(secs => $2::double precision))
     ON CONFLICT (name) DO UPDATE
       SET last_run_at = EXCLUDED.last_run_at, next_run_at = EXCLUDED.next_run_at`,
    [task.name, task.intervalMs / 1000],
  );
}

/**
 * Exécute une tâche si elle est due, sous verrou consultatif PostgreSQL :
 * deux instances (ou le Cron Job et le bot) ne l'exécutent jamais en même temps.
 */
async function runTask(client, task) {
  if (running.has(task.name)) return 'busy';
  running.add(task.name);

  try {
    const result = await db.withAdvisoryLock(`task:${task.name}`, async () => {
      if (!(await isDue(task))) return 'not_due';
      await task.run(client);
      if (task.persistent) await markRun(task);
      return 'ran';
    });
    return result.acquired ? result.value : 'locked';
  } catch (error) {
    // L'échéance n'est pas avancée : la tâche sera retentée au prochain passage.
    logger.error(`Tâche planifiée en échec : ${task.name}`, error);
    return 'failed';
  } finally {
    running.delete(task.name);
  }
}

/** Exécute toutes les tâches dues (appelé par le Cron Job via /internal/tick). */
async function runDue(client) {
  const summary = {};
  for (const task of tasks.values()) summary[task.name] = await runTask(client, task);
  return summary;
}

function start(client) {
  for (const task of tasks.values()) {
    const every = task.checkEveryMs ?? Math.min(task.intervalMs, FIVE_MINUTES);
    timers.push(setInterval(() => void runTask(client, task), every));
    setImmediate(() => void runTask(client, task));
  }
  logger.info(`Planificateur démarré (${tasks.size} tâche(s))`);
}

function stop() {
  while (timers.length > 0) clearInterval(timers.pop());
}

module.exports = { register, start, stop, runDue };
