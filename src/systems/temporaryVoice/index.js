'use strict';

const { ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder, MessageFlags, PermissionFlagsBits } = require('discord.js');
const tempVoice = require('../../database/repositories/tempVoice');
const logs = require('../logs');
const manager = require('./manager');
const panel = require('./panel');
const { embed, notice } = require('../../utils/embeds');
const { customId } = require('../../utils/customId');
const { UserError } = require('../../utils/errors');
const { fetchMember, ts } = require('../../utils/discord');
const { memberHasRole, assertBotPermissions } = require('../../utils/permissions');

const renameHistory = new Map(); // channelId -> horodatages des renommages récents

/** Discord limite les renommages à 2 par 10 minutes et par salon : on prévient plutôt que de bloquer. */
function assertCanRename(channelId) {
  const now = Date.now();
  const recent = (renameHistory.get(channelId) ?? []).filter((time) => now - time < 10 * 60 * 1000);
  if (recent.length >= 2) {
    throw new UserError('Discord limite les changements de nom : réessayez dans quelques minutes.');
  }
  recent.push(now);
  renameHistory.set(channelId, recent);
}

/** Seul le propriétaire (ou le staff configuré, ou un administrateur) gère le salon. */
async function authorize(interaction) {
  const row = await tempVoice.get(interaction.channelId);
  if (!row) throw new UserError("Ce salon n'est pas un salon vocal temporaire.");

  const isOwner = row.owner_id === interaction.user.id;
  const isAdmin = interaction.memberPermissions?.has(PermissionFlagsBits.Administrator);
  let isStaff = false;
  if (!isOwner && !isAdmin) {
    const staffRoles = await manager.getStaffRoles(interaction.guildId);
    isStaff = staffRoles.some((roleId) => memberHasRole(interaction.member, roleId));
  }
  if (!isOwner && !isAdmin && !isStaff) throw new UserError('Seul le propriétaire peut gérer ce salon.');

  const channel = interaction.guild.channels.cache.get(row.channel_id);
  if (!channel) throw new UserError('Ce salon est introuvable.');
  assertBotPermissions(channel, ['ViewChannel', 'ManageChannels', 'ManageRoles']);
  return { row, channel };
}

function textModal(action, title, label, placeholder, maxLength) {
  return new ModalBuilder()
    .setCustomId(customId('voice', action))
    .setTitle(title)
    .addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder().setCustomId('value').setLabel(label).setPlaceholder(placeholder).setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(maxLength),
      ),
    );
}

async function audit(interaction, details, targetId) {
  await logs.log(interaction.guild, { action: 'voice_action', authorId: interaction.user.id, targetId, details });
}

async function info(interaction, row, channel) {
  const access = await tempVoice.listAccess(row.channel_id);
  const bans = access.filter((entry) => entry.type === 'ban').length;
  const allowed = access.filter((entry) => entry.type === 'allow').length;
  await interaction.reply({
    embeds: [
      embed({
        title: channel.name,
        fields: [
          { name: 'Propriétaire', value: `<@${row.owner_id}>`, inline: true },
          { name: 'Limite', value: channel.userLimit ? String(channel.userLimit) : 'Illimitée', inline: true },
          { name: 'État', value: row.locked ? 'Verrouillé' : 'Ouvert', inline: true },
          { name: 'Connectés', value: String(channel.members.size), inline: true },
          { name: 'Bannis', value: String(bans), inline: true },
          { name: 'Autorisés', value: String(allowed), inline: true },
          { name: 'Créé', value: ts(row.created_at, 'R') },
        ],
      }),
    ],
    flags: MessageFlags.Ephemeral,
  });
}

async function handleSelect(interaction, action) {
  const { row, channel } = await authorize(interaction);
  const user = interaction.users.first();
  if (!user) throw new UserError('Aucun membre sélectionné.');
  const guild = interaction.guild;

  let message;
  if (action === 'ban' || action === 'allow') {
    const target = await fetchMember(guild, user.id);
    if (!target) throw new UserError('Ce membre est introuvable sur le serveur.');
    if (action === 'ban') {
      if (target.id === row.owner_id) throw new UserError('Vous ne pouvez pas bannir le propriétaire.');
      if (target.user.bot) throw new UserError('Vous ne pouvez pas bannir un bot.');
      if (target.permissions.has(PermissionFlagsBits.Administrator)) throw new UserError('Un administrateur ne peut pas être banni du salon.');
      const staffRoles = await manager.getStaffRoles(guild.id);
      if (staffRoles.some((roleId) => memberHasRole(target, roleId))) throw new UserError('Un membre du staff ne peut pas être banni du salon.');

      await channel.permissionOverwrites.edit(target, { Connect: false, ViewChannel: false }, { reason: 'Banni du salon vocal' });
      if (target.voice.channelId === channel.id) await target.voice.disconnect('Banni du salon vocal').catch(() => {});
      await tempVoice.setAccess(channel.id, target.id, 'ban');
      message = `<@${target.id}> est banni du salon.`;
    } else {
      await channel.permissionOverwrites.edit(target, { Connect: true, ViewChannel: true }, { reason: 'Autorisé dans le salon vocal' });
      await tempVoice.setAccess(channel.id, target.id, 'allow');
      message = `<@${target.id}> est autorisé à rejoindre le salon.`;
    }
  } else {
    const expected = action === 'unban' ? 'ban' : 'allow';
    if ((await tempVoice.getAccess(channel.id, user.id)) !== expected) {
      throw new UserError(expected === 'ban' ? "Ce membre n'est pas banni de ce salon." : "Ce membre n'a pas d'autorisation dans ce salon.");
    }
    await channel.permissionOverwrites.delete(user, action === 'unban' ? 'Débanni du salon vocal' : 'Autorisation retirée');
    await tempVoice.removeAccess(channel.id, user.id);
    message = action === 'unban' ? `<@${user.id}> n'est plus banni.` : `L'autorisation de <@${user.id}> est retirée.`;
  }

  await audit(interaction, `${action} : <@${user.id}> dans <#${channel.id}>`, user.id);
  // Réaffiche le panneau pour réinitialiser le menu, puis confirme à part.
  await interaction.update({ components: panel.components() });
  await interaction.followUp({ embeds: [notice(message)], flags: MessageFlags.Ephemeral });
}

module.exports = {
  name: 'temporaryVoice',

  components: {
    domain: 'voice',
    blacklistable: true,

    async button(interaction, [action]) {
      const { row, channel } = await authorize(interaction);

      if (action === 'rename') return interaction.showModal(textModal('rename', 'Nom du salon', 'Nouveau nom', channel.name, 100));
      if (action === 'limit') return interaction.showModal(textModal('limit', 'Limite de membres', '0 = illimitée, maximum 99', '0', 2));
      if (action === 'info') return info(interaction, row, channel);

      if (action === 'lock' || action === 'unlock') {
        const locking = action === 'lock';
        if (Boolean(row.locked) === locking) throw new UserError(locking ? 'Le salon est déjà verrouillé.' : "Le salon n'est pas verrouillé.");
        await channel.permissionOverwrites.edit(interaction.guild.roles.everyone, { Connect: locking ? false : null }, { reason: locking ? 'Salon verrouillé' : 'Salon déverrouillé' });
        await tempVoice.setLocked(channel.id, locking);
        await audit(interaction, `${locking ? 'Verrouillage' : 'Déverrouillage'} de <#${channel.id}>`);
        await interaction.reply({ embeds: [notice(locking ? 'Le salon est verrouillé.' : 'Le salon est déverrouillé.')], flags: MessageFlags.Ephemeral });
      }
    },

    async select(interaction, [action]) {
      if (!['ban', 'unban', 'allow', 'revoke'].includes(action)) throw new UserError("Ce composant n'est plus actif.");
      await handleSelect(interaction, action);
    },

    async modal(interaction, [action]) {
      const { channel } = await authorize(interaction);
      const value = interaction.fields.getTextInputValue('value').trim();

      if (action === 'rename') {
        if (value.length < 1 || value.length > 100) throw new UserError('Le nom doit contenir entre 1 et 100 caractères.');
        assertCanRename(channel.id);
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        await channel.setName(value, `Renommé par ${interaction.user.tag}`);
        await audit(interaction, `Renommage en « ${value} » : <#${channel.id}>`);
        await interaction.editReply({ embeds: [notice('Le nom du salon a été modifié.')] });
      } else if (action === 'limit') {
        if (!/^\d{1,2}$/.test(value)) throw new UserError('La limite doit être un nombre entre 0 et 99.');
        const limit = Number(value);
        await channel.setUserLimit(limit, `Limite modifiée par ${interaction.user.tag}`);
        await audit(interaction, `Limite : ${limit === 0 ? 'illimitée' : limit} dans <#${channel.id}>`);
        await interaction.reply({ embeds: [notice(limit === 0 ? 'Le salon n\'a plus de limite.' : `La limite est fixée à ${limit} membre(s).`)], flags: MessageFlags.Ephemeral });
      }
    },
  },

  async onReady(client) {
    await manager.reconcile(client);
  },
};
