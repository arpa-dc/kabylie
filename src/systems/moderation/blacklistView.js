'use strict';

const blacklist = require('../../database/repositories/blacklist');
const { embed } = require('../../utils/embeds');
const { button, row } = require('../../utils/buttons');
const { customId } = require('../../utils/customId');
const { ts, truncate } = require('../../utils/discord');

const PAGE_SIZE = 10;

/** Construit une page de la blacklist (embed + boutons de pagination). */
async function buildPage(guildId, requestedPage) {
  const total = await blacklist.count(guildId);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(Math.max(0, requestedPage), pages - 1);
  const entries = await blacklist.list(guildId, PAGE_SIZE, page * PAGE_SIZE);

  const lines = entries.map(
    (entry) =>
      `<@${entry.user_id}> (${entry.user_id})\n${truncate(entry.reason || 'Aucune raison', 150)} · par <@${entry.author_id}> · ${ts(entry.created_at, 'd')}`,
  );

  const description = total === 0 ? 'La blacklist est vide.' : `${total} membre(s) · page ${page + 1}/${pages}\n\n${lines.join('\n\n')}`;

  return {
    embeds: [embed({ title: 'Blacklist', description })],
    components:
      pages > 1
        ? [
            row(
              button({ id: customId('bl', 'page', page - 1), label: 'Précédent', disabled: page === 0 }),
              button({ id: customId('bl', 'page', page + 1), label: 'Suivant', disabled: page >= pages - 1 }),
            ),
          ]
        : [],
    allowedMentions: { parse: [] },
  };
}

module.exports = { buildPage };
