'use strict';

const { ChannelType, MessageFlags, OverwriteType, PermissionFlagsBits } = require('discord.js');
const repo = require('../../database/repositories/tickets');
const settings = require('../../database/repositories/settings');
const logs = require('../logs');
const render = require('./render');
const transcript = require('./transcript');
const { embed, notice } = require('../../utils/embeds');
const { button, row } = require('../../utils/buttons');
const { customId } = require('../../utils/customId');
const { UserError } = require('../../utils/errors');
const { fetchMember, mergeOverwrites, ts } = require('../../utils/discord');
const { memberHasRole, assertBotPermissions, assertNotBlacklisted } = require('../../utils/permissions');
const { withLock } = require('../../utils/locks');
const logger = require('../../utils/logger');

const MEMBER_ALLOW = ['ViewChannel', 'SendMessages', 'ReadMessageHistory', 'AttachFiles', 'EmbedLinks'];
const STAFF_ALLOW = [...MEMBER_ALLOW, 'ManageMessages'];
const BOT_ALLOW = [...STAFF_ALLOW, 'ManageChannels', 'ManageRoles'];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function getConfig(guildId) {
  const config = (await settings.get(guildId, 'ticket_config', {})) ?? {};
  return { transcriptChannel: config.transcriptChannel ?? null, format: config.format === 'txt' ? 'txt' : 'html' };
}

/** Charge le ticket du salon courant et les droits du membre qui agit. */
async function context(interaction) {
  const ticket = await repo.getByChannel(interaction.channelId);
  if (!ticket) throw new UserError("Ce salon n'est pas un ticket actif.");

  const category = ticket.category_id ? await repo.getCategory(ticket.category_id) : null;
  const isAdmin = Boolean(interaction.memberPermissions?.has(PermissionFlagsBits.Administrator));
  const isStaff = isAdmin || (category?.staff_role_ids ?? []).some((roleId) => memberHasRole(interaction.member, roleId));
  return { ticket, category, channel: interaction.channel, isAdmin, isStaff, isOwner: ticket.owner_id === interaction.user.id };
}

function requireStaff(ctx) {
  if (!ctx.isStaff) throw new UserError('Cette action est réservée au staff.');
}

// --- Ouverture ------------------------------------------------------------

async function open(interaction, categoryId) {
  await assertNotBlacklisted(interaction);
  const category = await repo.getCategory(Number(categoryId));
  if (!category) throw new UserError("Cette catégorie n'existe plus.");

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const { guild, user } = interaction;

  await withLock(`ticket:${user.id}:${category.id}`, async () => {
    const existing = await repo.getOpenForOwner(guild.id, user.id, category.id);
    if (existing) {
      if (guild.channels.cache.has(existing.channel_id)) {
        throw new UserError(`Vous avez déjà un ticket ouvert dans cette catégorie : <#${existing.channel_id}>.`);
      }
      await repo.markDeleted(existing.id); // salon supprimé à la main
    }

    assertBotPermissions(guild, ['ManageChannels', 'ManageRoles', 'ViewChannel']);

    const parentChannel = category.discord_category_id ? guild.channels.cache.get(category.discord_category_id) : null;
    const parent = parentChannel?.type === ChannelType.GuildCategory ? parentChannel : null;
    const staffRoleIds = (category.staff_role_ids ?? []).filter((id) => guild.roles.cache.has(id));

    const id = await repo.reserveId();
    const name = render.channelName(category.channel_name_template, { user: user.username, id, category: category.name });

    const overwrites = mergeOverwrites(parent, [
      { id: guild.roles.everyone.id, type: OverwriteType.Role, deny: ['ViewChannel'] },
      { id: user.id, type: OverwriteType.Member, allow: MEMBER_ALLOW },
      { id: guild.members.me.id, type: OverwriteType.Member, allow: BOT_ALLOW },
      ...staffRoleIds.map((roleId) => ({ id: roleId, type: OverwriteType.Role, allow: STAFF_ALLOW })),
    ]);

    const channel = await guild.channels.create({
      name,
      type: ChannelType.GuildText,
      parent: parent?.id,
      topic: `Ticket #${id} - ${user.tag} (${user.id})`,
      permissionOverwrites: overwrites,
      reason: `Ticket de ${user.tag}`,
    });

    let ticket;
    try {
      ticket = await repo.insertTicket({ id, guildId: guild.id, channelId: channel.id, ownerId: user.id, categoryId: category.id });
    } catch (error) {
      await channel.delete('Ticket en double').catch(() => {});
      // Index unique : un clic simultané a déjà créé le ticket.
      if (error.code === '23505') throw new UserError('Vous avez déjà un ticket ouvert dans cette catégorie.');
      throw error;
    }

    await channel.send(render.welcomePayload({ ticket, category, ownerId: user.id, staffRoleIds }));
    await logs.log(guild, {
      action: 'ticket_create',
      authorId: user.id,
      targetId: user.id,
      details: `Ticket #${ticket.id} (${category.name}) : <#${channel.id}>`,
    });
    await interaction.editReply({ embeds: [notice(`Votre ticket a été créé : <#${channel.id}>.`)] });
  });
}

// --- Gestion --------------------------------------------------------------

async function close(interaction) {
  const ctx = await context(interaction);
  const memberMayClose = ctx.isOwner && (ctx.category?.member_can_close ?? true);
  if (!ctx.isStaff && !memberMayClose) throw new UserError('Vous ne pouvez pas fermer ce ticket.');

  const closed = await repo.close(ctx.ticket.id, interaction.user.id);
  if (!closed) throw new UserError('Ce ticket est déjà fermé.');

  await ctx.channel.permissionOverwrites.edit(ctx.ticket.owner_id, { SendMessages: false }, { reason: 'Ticket fermé' }).catch(() => {});
  await interaction.reply({
    embeds: [embed({ title: 'Ticket fermé', description: ctx.category?.close_message || render.DEFAULT_CLOSE, timestamp: true })],
    components: render.manageComponents('closed'),
  });
  await logs.log(interaction.guild, {
    action: 'ticket_close',
    authorId: interaction.user.id,
    targetId: ctx.ticket.owner_id,
    details: `Ticket #${ctx.ticket.id} : <#${ctx.channel.id}>`,
  });
}

async function reopen(interaction) {
  const ctx = await context(interaction);
  requireStaff(ctx);

  let reopened;
  try {
    reopened = await repo.reopen(ctx.ticket.id);
  } catch (error) {
    if (error.code === '23505') throw new UserError('Ce membre a déjà ouvert un autre ticket dans cette catégorie.');
    throw error;
  }
  if (!reopened) throw new UserError("Ce ticket n'est pas fermé.");

  await ctx.channel.permissionOverwrites.edit(ctx.ticket.owner_id, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true }, { reason: 'Ticket réouvert' }).catch(() => {});
  await interaction.reply({
    embeds: [embed({ title: 'Ticket réouvert', description: `Réouvert par <@${interaction.user.id}>.`, timestamp: true })],
    components: render.manageComponents('open'),
    allowedMentions: { parse: [] },
  });
  await logs.log(interaction.guild, {
    action: 'ticket_reopen',
    authorId: interaction.user.id,
    targetId: ctx.ticket.owner_id,
    details: `Ticket #${ctx.ticket.id} : <#${ctx.channel.id}>`,
  });
}

async function claim(interaction) {
  const ctx = await context(interaction);
  requireStaff(ctx);
  if (ctx.ticket.status !== 'open') throw new UserError('Ce ticket est fermé.');

  const claimed = await repo.claim(ctx.ticket.id, interaction.user.id);
  if (!claimed) {
    const current = await repo.getByChannel(ctx.channel.id);
    throw new UserError(`Ce ticket est déjà pris en charge par <@${current?.claimed_by}>.`);
  }
  await interaction.reply({ embeds: [notice(`<@${interaction.user.id}> prend en charge ce ticket.`)], allowedMentions: { parse: [] } });
  await logs.log(interaction.guild, { action: 'ticket_claim', authorId: interaction.user.id, targetId: ctx.ticket.owner_id, details: `Ticket #${ctx.ticket.id}` });
}

async function unclaim(interaction) {
  const ctx = await context(interaction);
  requireStaff(ctx);
  if (!ctx.ticket.claimed_by) throw new UserError("Ce ticket n'est pas réclamé.");
  if (ctx.ticket.claimed_by !== interaction.user.id && !ctx.isAdmin) {
    throw new UserError(`Seul <@${ctx.ticket.claimed_by}> ou un administrateur peut libérer ce ticket.`);
  }

  await repo.unclaim(ctx.ticket.id);
  await interaction.reply({ embeds: [notice('Ce ticket est de nouveau disponible.')] });
  await logs.log(interaction.guild, { action: 'ticket_unclaim', authorId: interaction.user.id, targetId: ctx.ticket.owner_id, details: `Ticket #${ctx.ticket.id}` });
}

async function info(interaction) {
  const ctx = await context(interaction);
  if (!ctx.isStaff && !ctx.isOwner) throw new UserError('Vous ne pouvez pas consulter ce ticket.');

  const { ticket } = ctx;
  await interaction.reply({
    embeds: [
      embed({
        title: `Ticket #${ticket.id}`,
        fields: [
          { name: 'Propriétaire', value: `<@${ticket.owner_id}>`, inline: true },
          { name: 'Catégorie', value: ctx.category?.name ?? 'Supprimée', inline: true },
          { name: 'Statut', value: ticket.status === 'open' ? 'Ouvert' : 'Fermé', inline: true },
          { name: 'Réclamé par', value: ticket.claimed_by ? `<@${ticket.claimed_by}>` : '—', inline: true },
          { name: 'Ouvert', value: ts(ticket.created_at, 'f'), inline: true },
          { name: 'Fermé', value: ticket.closed_at ? ts(ticket.closed_at, 'f') : '—', inline: true },
        ],
      }),
    ],
    flags: MessageFlags.Ephemeral,
    allowedMentions: { parse: [] },
  });
}

async function sendTranscript(interaction) {
  const ctx = await context(interaction);
  if (!ctx.isStaff && !ctx.isOwner) throw new UserError('Vous ne pouvez pas générer la transcription.');

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const config = await getConfig(interaction.guildId);
  const result = await transcript.generate(ctx.channel, ctx.ticket, config.format);
  await repo.saveTranscript(ctx.ticket.id, result.format, result.content);

  await interaction.editReply({ embeds: [notice(`Transcription générée (${result.count} message(s)).`)], files: [result.attachment] });
  await logs.log(interaction.guild, { action: 'ticket_transcript', authorId: interaction.user.id, targetId: ctx.ticket.owner_id, details: `Ticket #${ctx.ticket.id}` });
}

async function askDelete(interaction) {
  const ctx = await context(interaction);
  requireStaff(ctx);
  await interaction.reply({
    embeds: [notice('Supprimer ce ticket ? Une transcription sera conservée, puis le salon sera supprimé.')],
    components: [row(button({ id: customId('ticket', 'deleteconfirm'), label: 'Confirmer la suppression', style: 'danger' }))],
    flags: MessageFlags.Ephemeral,
  });
}

async function confirmDelete(interaction) {
  const ctx = await context(interaction);
  requireStaff(ctx);

  await interaction.update({ embeds: [notice('Suppression en cours...')], components: [] });

  const config = await getConfig(interaction.guildId);
  try {
    const result = await transcript.generate(ctx.channel, ctx.ticket, config.format);
    await repo.saveTranscript(ctx.ticket.id, result.format, result.content);

    if (config.transcriptChannel) {
      const target = await interaction.client.channels.fetch(config.transcriptChannel).catch(() => null);
      if (target?.isTextBased()) {
        await target.send({
          embeds: [
            embed({
              title: `Transcription du ticket #${ctx.ticket.id}`,
              fields: [
                { name: 'Propriétaire', value: `<@${ctx.ticket.owner_id}>`, inline: true },
                { name: 'Catégorie', value: ctx.category?.name ?? 'Supprimée', inline: true },
                { name: 'Supprimé par', value: `<@${interaction.user.id}>`, inline: true },
              ],
              timestamp: true,
            }),
          ],
          files: [result.attachment],
          allowedMentions: { parse: [] },
        });
      }
    }
  } catch (error) {
    logger.error(`Ticket #${ctx.ticket.id} : transcription impossible avant suppression`, error);
  }

  const deleted = await repo.markDeleted(ctx.ticket.id);
  if (!deleted) return;

  await logs.log(interaction.guild, {
    action: 'ticket_delete',
    authorId: interaction.user.id,
    targetId: ctx.ticket.owner_id,
    details: `Ticket #${ctx.ticket.id} (${ctx.channel.name})`,
  });
  await ctx.channel.send({ embeds: [notice('Ce ticket va être supprimé.')] }).catch(() => {});
  await sleep(3000);
  await ctx.channel.delete(`Ticket supprimé par ${interaction.user.tag}`).catch((error) => logger.warn(`Ticket #${ctx.ticket.id} : ${error.message}`));
}

async function changeMember(interaction, action) {
  const ctx = await context(interaction);
  requireStaff(ctx);
  const user = interaction.users.first();
  if (!user) throw new UserError('Aucun membre sélectionné.');

  if (action === 'add') {
    const member = await fetchMember(interaction.guild, user.id);
    if (!member) throw new UserError('Ce membre est introuvable sur le serveur.');
    await ctx.channel.permissionOverwrites.edit(member, Object.fromEntries(MEMBER_ALLOW.map((flag) => [flag, true])), { reason: `Ajouté par ${interaction.user.tag}` });
  } else {
    if (user.id === ctx.ticket.owner_id) throw new UserError('Vous ne pouvez pas retirer le propriétaire du ticket.');
    const overwrite = ctx.channel.permissionOverwrites.cache.get(user.id);
    if (!overwrite) throw new UserError("Ce membre n'a pas d'accès individuel à ce ticket.");
    await overwrite.delete(`Retiré par ${interaction.user.tag}`);
  }

  await logs.log(interaction.guild, {
    action: action === 'add' ? 'ticket_add' : 'ticket_remove',
    authorId: interaction.user.id,
    targetId: user.id,
    details: `Ticket #${ctx.ticket.id} : <#${ctx.channel.id}>`,
  });
  // Réaffiche les composants pour réinitialiser le menu, puis confirme.
  await interaction.update({ components: render.manageComponents(ctx.ticket.status) });
  await interaction.followUp({
    embeds: [notice(action === 'add' ? `<@${user.id}> a été ajouté au ticket.` : `<@${user.id}> a été retiré du ticket.`)],
    allowedMentions: { parse: [] },
  });
}

module.exports = { open, close, reopen, claim, unclaim, info, sendTranscript, askDelete, confirmDelete, changeMember, getConfig };
