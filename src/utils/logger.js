'use strict';

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };

function log(level, message, extra) {
  const threshold = LEVELS[(process.env.LOG_LEVEL || 'info').toLowerCase()] ?? LEVELS.info;
  if (LEVELS[level] < threshold) return;

  const line = `${new Date().toISOString()} [${level.toUpperCase()}] ${message}`;
  const out = level === 'error' ? console.error : level === 'warn' ? console.warn : console.log;

  if (extra instanceof Error) out(`${line}\n${extra.stack || extra.message}`);
  else if (extra !== undefined) out(line, extra);
  else out(line);
}

module.exports = {
  debug: (message, extra) => log('debug', message, extra),
  info: (message, extra) => log('info', message, extra),
  warn: (message, extra) => log('warn', message, extra),
  error: (message, extra) => log('error', message, extra),
};
