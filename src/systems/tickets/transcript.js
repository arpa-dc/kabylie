'use strict';

const { DateTime } = require('luxon');
const { AttachmentBuilder } = require('discord.js');

const MAX_MESSAGES = 2000;

async function collectMessages(channel, max = MAX_MESSAGES) {
  const collected = [];
  let before;
  while (collected.length < max) {
    const batch = await channel.messages.fetch({ limit: 100, before });
    if (batch.size === 0) break;
    collected.push(...batch.values());
    before = batch.last().id;
    if (batch.size < 100) break;
  }
  return collected.reverse(); // du plus ancien au plus récent
}

function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function when(date) {
  return DateTime.fromJSDate(new Date(date)).setZone('Europe/Paris').toFormat('dd/LL/yyyy HH:mm:ss');
}

function embedText(item) {
  return [item.title, item.description].filter(Boolean).join(' - ');
}

function renderTxt(ticket, channelName, messages) {
  const lines = [`Ticket #${ticket.id} - ${channelName}`, `Propriétaire : ${ticket.owner_id}`, `Messages : ${messages.length}`, ''];
  for (const message of messages) {
    lines.push(`[${when(message.createdAt)}] ${message.author?.tag ?? 'Inconnu'} : ${message.cleanContent ?? message.content ?? ''}`);
    for (const item of message.embeds ?? []) {
      const text = embedText(item);
      if (text) lines.push(`    [Embed] ${text}`);
    }
    for (const file of message.attachments?.values?.() ?? []) lines.push(`    [Fichier] ${file.name} ${file.url}`);
  }
  return lines.join('\n');
}

function renderHtml(ticket, channelName, messages) {
  const rows = messages
    .map((message) => {
      const embeds = (message.embeds ?? [])
        .map(embedText)
        .filter(Boolean)
        .map((text) => `<div class="e">${esc(text)}</div>`)
        .join('');
      const files = [...(message.attachments?.values?.() ?? [])]
        .map((file) => `<div class="f"><a href="${esc(file.url)}">${esc(file.name)}</a></div>`)
        .join('');
      return `<div class="m"><span class="a">${esc(message.author?.tag ?? 'Inconnu')}</span><span class="t">${when(message.createdAt)}</span><div class="c">${esc(message.cleanContent ?? message.content ?? '')}</div>${embeds}${files}</div>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><title>Ticket #${ticket.id}</title>
<style>body{font-family:system-ui,sans-serif;background:#fff;color:#111;max-width:860px;margin:2rem auto;padding:0 1rem}
h1{font-size:1.2rem}.meta{color:#666;font-size:.85rem;margin-bottom:1.5rem}.m{border-bottom:1px solid #eee;padding:.6rem 0}
.a{font-weight:600}.t{color:#888;font-size:.8rem;margin-left:.6rem}.c{white-space:pre-wrap;word-wrap:break-word;margin-top:.2rem}
.e{border-left:3px solid #ddd;padding-left:.6rem;margin-top:.3rem;color:#444}.f{margin-top:.3rem;font-size:.85rem}</style></head>
<body><h1>Ticket #${ticket.id} - ${esc(channelName)}</h1>
<div class="meta">Propriétaire : ${esc(ticket.owner_id)} · ${messages.length} message(s) · /kabylie</div>
${rows}
</body></html>`;
}

/** Génère la transcription d'un salon de ticket. Retourne { content, attachment, format }. */
async function generate(channel, ticket, format = 'html') {
  const messages = await collectMessages(channel);
  const content = format === 'txt' ? renderTxt(ticket, channel.name, messages) : renderHtml(ticket, channel.name, messages);
  const extension = format === 'txt' ? 'txt' : 'html';
  const attachment = new AttachmentBuilder(Buffer.from(content, 'utf8'), { name: `ticket-${ticket.id}.${extension}` });
  return { content, attachment, format: format === 'txt' ? 'txt' : 'html', count: messages.length };
}

module.exports = { generate, renderTxt, renderHtml, collectMessages };
