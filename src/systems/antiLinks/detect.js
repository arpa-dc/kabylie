'use strict';

// Extensions fiables : détectées même sans protocole ("exemple.com").
const STRONG_TLDS = [
  'com', 'net', 'org', 'io', 'gg', 'xyz', 'info', 'biz', 'link', 'live', 'site', 'online', 'shop', 'store', 'app',
  'dev', 'club', 'tv', 'ly', 'gl', 'gd', 'cc', 'ws', 'tk', 'ml', 'ga', 'cf', 'vc', 'cx', 'top', 'cloud', 'page',
];
// Extensions courtes pouvant apparaître par faute de frappe ("salut.me", "ok.fr") :
// détectées seulement avec protocole, "www." ou un chemin (ex. t.co/abc, bit.do/x).
const WEAK_TLDS = ['fr', 'de', 'uk', 'es', 'it', 'nl', 'be', 'ch', 'ca', 'us', 'eu', 'ru', 'co', 'me', 'ai', 'sh', 'fm', 'to', 'do', 'ie', 'pl', 'pt', 'br', 'in'];

const URL_RE = /\b(?:[a-z][a-z0-9+.-]{1,15}:\/\/|www\.)[^\s<>"'`]+/gi;
const BARE_RE = new RegExp(
  `(?<![\\w@.\\-/])((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+(${[...STRONG_TLDS, ...WEAK_TLDS].join('|')}))(?![a-z0-9-])(?::\\d{1,5})?([/?#][^\\s<>"'\`]*)?`,
  'gi',
);

/** Neutralise les contournements courants : caractères larges, invisibles, "[.]", "(dot)", "hxxp". */
function normalize(text) {
  return String(text ?? '')
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, '')
    .replace(/\[\s*\.\s*\]|\(\s*\.\s*\)|\{\s*\.\s*\}/g, '.')
    .replace(/\s*[[(]\s*dot\s*[\])]\s*/gi, '.')
    .replace(/\bhxxp(s?):/gi, 'http$1:');
}

function hostOf(raw) {
  let value = raw.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/^\/\//, '');
  value = value.split(/[/?#]/)[0];
  value = value.replace(/^.*@/, '').replace(/:\d+$/, '');
  return value.toLowerCase().replace(/[.,;:!?)\]}]+$/, '').replace(/\.+$/, '');
}

/** Retourne la liste des hôtes (sans doublon) trouvés dans le texte. */
function extractHosts(text) {
  const normalized = normalize(text);
  const hosts = new Set();

  for (const [match] of normalized.matchAll(URL_RE)) {
    const host = hostOf(match);
    if (host.includes('.')) hosts.add(host);
  }

  for (const match of normalized.matchAll(BARE_RE)) {
    const [, host, tld, path] = match;
    const lowered = host.toLowerCase();
    const strong = STRONG_TLDS.includes(tld.toLowerCase());
    if (strong || path) hosts.add(lowered);
  }
  return [...hosts];
}

function normalizeDomain(input) {
  const host = hostOf(String(input ?? '').trim());
  return /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(host) ? host : null;
}

function isWhitelisted(host, domains) {
  return domains.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

/** Premier hôte non autorisé du message, ou null s'il n'y en a pas. */
function findViolation(text, whitelistDomains = []) {
  return extractHosts(text).find((host) => !isWhitelisted(host, whitelistDomains)) ?? null;
}

module.exports = { extractHosts, findViolation, normalizeDomain, isWhitelisted };
