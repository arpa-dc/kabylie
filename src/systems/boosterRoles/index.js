'use strict';

const { ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder, MessageFlags } = require('discord.js');
const env = require('../../config/env');
const { CHANNELS, ROLES } = require('../../config/constants');
const repo = require('../../database/repositories/boosterRoles');
const settings = require('../../database/repositories/settings');
const logs = require('../logs');
const { embed } = require('../../utils/embeds');
const { button, row } = require('../../utils/buttons');
const { customId } = require('../../utils/customId');
const { UserError } = require('../../utils/errors');
const { fetchMember, parseHexColor } = require('../../utils/discord');
const { assertBotPermissions } = require('../../utils/permissions');
const { upsertPanel } = require('../../utils/panels');
const { withLock } = require('../../utils/locks');
const logger = require('../../utils/logger');

const PANEL_KEY = 'booster_panel';
const TITLE = 'Rôle personnalisé';
const NAME_RE = /^[^@\r\n\t]{2,32}$/;

function panelPayload() {
  return {
    embeds: [
      embed({
        title: TITLE,
        description: 'Réservé aux membres qui boostent le serveur.\nChoisissez le nom et la couleur de votre rôle.',
      }),
    ],
    components: [row(button({ id: customId('boost', 'create'), label: 'Créer mon rôle' }))],
  };
}

async function publishPanel(client) {
  return upsertPanel(client, {
    key: PANEL_KEY,
    channelId: CHANNELS.BOOSTER_PANEL,
    payload: panelPayload(),
    matches: (m) => m.embeds[0]?.title === TITLE,
  });
}

async function getPolicy(guildId) {
  return (await settings.get(guildId, 'booster_policy', 'delete')) === 'keep' ? 'keep' : 'delete';
}

/** Vérifie les conditions d'accès et retourne le membre à jour. */
async function assertEligible(interaction) {
  const member = await fetchMember(interaction.guild, interaction.user.id);
  if (!member?.premiumSince) throw new UserError('Cette fonctionnalité est réservée aux boosters du serveur.');

  const existing = await repo.get(interaction.guildId, member.id);
  if (existing) {
    if (interaction.guild.roles.cache.has(existing.role_id)) {
      throw new UserError(`Vous possédez déjà un rôle personnalisé : <@&${existing.role_id}>.`);
    }
    // Le rôle a été supprimé à la main : on libère l'emplacement.
    await repo.remove(interaction.guildId, member.id);
  }
  return member;
}

function openModal() {
  const input = (id, label, placeholder, max) =>
    new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId(id)
        .setLabel(label)
        .setPlaceholder(placeholder)
        .setStyle(TextInputStyle.Short)
        .setRequired(true)
        .setMinLength(id === 'color' ? 6 : 2)
        .setMaxLength(max),
    );

  return new ModalBuilder()
    .setCustomId(customId('boost', 'modal'))
    .setTitle('Créer mon rôle')
    .addComponents(input('name', 'Nom du rôle', 'Entre 2 et 32 caractères', 32), input('color', 'Couleur (HEX)', '#FFFFFF', 7));
}

async function createRole(interaction, member, name, color) {
  const { guild } = interaction;

  const anchor = guild.roles.cache.get(ROLES.BOOSTER_ANCHOR) ?? (await guild.roles.fetch(ROLES.BOOSTER_ANCHOR).catch(() => null));
  if (!anchor) throw new UserError('Le rôle de référence est introuvable. Contactez le staff.');

  assertBotPermissions(guild, ['ManageRoles']);
  if (guild.members.me.roles.highest.position < anchor.position + 2) {
    throw new UserError('Mon rôle doit être placé plus haut dans la hiérarchie pour créer ces rôles. Contactez le staff.');
  }

  if (guild.roles.cache.some((role) => role.name.toLowerCase() === name.toLowerCase())) {
    throw new UserError('Ce nom est déjà utilisé par un autre rôle.');
  }

  const reason = `Rôle personnalisé de ${member.user.tag}`;
  const role = await guild.roles.create({ name, color, permissions: [], mentionable: false, hoist: false, reason });

  try {
    await role.setPosition(anchor.position + 1, { reason });
    await member.roles.add(role, reason);
    const saved = await repo.insert({
      guildId: guild.id,
      userId: member.id,
      roleId: role.id,
      name,
      color: `#${color.toString(16).padStart(6, '0').toUpperCase()}`,
    });
    if (!saved) throw new UserError('Vous possédez déjà un rôle personnalisé.');
  } catch (error) {
    await role.delete('Annulation : création du rôle personnalisé impossible').catch(() => {});
    throw error;
  }

  await logs.log(guild, {
    action: 'booster_role_create',
    authorId: member.id,
    targetId: member.id,
    details: `Rôle : <@&${role.id}> (${name})`,
  });
  return role;
}

async function removeBoosterRole(guild, rowData, reason) {
  const role = guild.roles.cache.get(rowData.role_id);
  if (role) await role.delete(reason).catch((error) => logger.warn(`Suppression du rôle ${rowData.role_id} impossible : ${error.message}`));
  await repo.remove(guild.id, rowData.user_id);
  await logs.log(guild, {
    action: 'booster_role_delete',
    targetId: rowData.user_id,
    reason,
    details: `Rôle : ${rowData.name}`,
  });
}

/** Un membre perd son boost : applique la politique configurée (supprimer ou conserver). */
async function handleUnboost(member) {
  if (member.guild.id !== env.GUILD_ID || member.premiumSince) return;
  if ((await getPolicy(member.guild.id)) !== 'delete') return;
  const rowData = await repo.get(member.guild.id, member.id);
  if (rowData) await removeBoosterRole(member.guild, rowData, 'Le membre ne booste plus le serveur');
}

async function handleMemberLeft(member) {
  if (member.guild.id !== env.GUILD_ID) return;
  const rowData = await repo.get(member.guild.id, member.id);
  if (rowData) await removeBoosterRole(member.guild, rowData, 'Le membre a quitté le serveur');
}

/** Filet de sécurité : rattrape les changements manqués (redémarrage, cache incomplet). */
async function reconcile(client) {
  const guild = client.guilds.cache.get(env.GUILD_ID);
  if (!guild) return;
  const policy = await getPolicy(guild.id);

  for (const rowData of await repo.list(guild.id)) {
    if (!guild.roles.cache.has(rowData.role_id)) {
      await repo.remove(guild.id, rowData.user_id);
      continue;
    }
    const member = await fetchMember(guild, rowData.user_id);
    if (!member) await removeBoosterRole(guild, rowData, 'Le membre a quitté le serveur');
    else if (!member.premiumSince && policy === 'delete') await removeBoosterRole(guild, rowData, 'Le membre ne booste plus le serveur');
  }
}

module.exports = {
  name: 'boosterRoles',
  publishPanel,
  handleUnboost,
  handleMemberLeft,
  components: {
    domain: 'boost',
    blacklistable: true,

    async button(interaction, [action]) {
      if (action !== 'create') return;
      await assertEligible(interaction);
      await interaction.showModal(openModal());
    },

    async modal(interaction, [action]) {
      if (action !== 'modal') return;
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      const name = interaction.fields.getTextInputValue('name').trim().replace(/\s+/g, ' ');
      const color = parseHexColor(interaction.fields.getTextInputValue('color'));
      if (!NAME_RE.test(name)) throw new UserError('Nom invalide : 2 à 32 caractères, sans « @ » ni retour à la ligne.');
      if (color === null) throw new UserError('Couleur invalide. Utilisez le format HEX, par exemple #FFFFFF.');

      // Un seul traitement à la fois par membre : plusieurs clics ne peuvent pas créer plusieurs rôles.
      await withLock(`boost:${interaction.user.id}`, async () => {
        const member = await assertEligible(interaction);
        const role = await createRole(interaction, member, name, color);
        await interaction.editReply({ embeds: [embed({ description: `Votre rôle <@&${role.id}> a été créé et vous a été attribué.` })] });
      });
    },
  },

  tasks: [{ name: 'booster-reconcile', intervalMs: 30 * 60 * 1000, run: reconcile }],

  async onReady(client) {
    await publishPanel(client);
  },
};
