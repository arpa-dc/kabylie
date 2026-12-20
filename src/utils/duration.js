'use strict';

const UNITS = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000, w: 604_800_000 };

/** Convertit "10m", "2h30m", "1d" en millisecondes. Retourne null si invalide. */
function parseDuration(input) {
  if (typeof input !== 'string') return null;
  const value = input.trim().toLowerCase().replace(/\s+/g, '');
  if (!/^(\d+[smhdw])+$/.test(value)) return null;

  let total = 0;
  for (const [, amount, unit] of value.matchAll(/(\d+)([smhdw])/g)) {
    total += Number(amount) * UNITS[unit];
  }
  return total > 0 && Number.isSafeInteger(total) ? total : null;
}

/** Formate une durée en français : "1 j 2 h 5 min". */
function formatDuration(ms) {
  let seconds = Math.floor(ms / 1000);
  if (seconds <= 0) return '0 s';

  const days = Math.floor(seconds / 86_400);
  seconds %= 86_400;
  const hours = Math.floor(seconds / 3_600);
  seconds %= 3_600;
  const minutes = Math.floor(seconds / 60);
  seconds %= 60;

  const parts = [];
  if (days) parts.push(`${days} j`);
  if (hours) parts.push(`${hours} h`);
  if (minutes) parts.push(`${minutes} min`);
  if (seconds) parts.push(`${seconds} s`);
  return parts.join(' ');
}

module.exports = { parseDuration, formatDuration };
