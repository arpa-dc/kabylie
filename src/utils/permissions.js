'use strict';

const { PermissionFlagsBits, PermissionsBitField } = require('discord.js');
const { ROLES } = require('../config/constants');
const { UserError } = require('./errors');
const blacklist = require('../database/repositories/blacklist');

const PERMISSION_LABELS = {
  ViewChannel: 'Voir les salons',
  SendMessages: 'Envoyer des messages',
  EmbedLinks: 'Intégrer des liens',
  ReadMessageHistory: "Voir les anciens messages",
  ManageRoles: 'Gérer les rôles',
  ManageChannels: 'Gérer les salons',
  ManageMessages: 'Gérer les messages',
  ModerateMembers: 'Exclure temporairement des membres',
  KickMembers: 'Expulser des membres',
  MoveMembers: 'Déplacer des membres',
  Connect: 'Se connecter',
};

function memberHasRole(member, roleId) {
  const roles = member?.roles;
  if (!roles) return false;
  if (Array.isArray(roles)) return roles.includes(roleId);
  return roles.cache.has(roleId);
}

const ACCESS = {
  everyone: () => true,
  admin: (interaction) => Boolean(interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)),
  timeoutMod: (interaction) =>
    Boolean(interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) ||
    memberHasRole(interaction.member, ROLES.TIMEOUT_MOD),
};

/** Vérification côté serveur, exécutée à chaque utilisation d'une commande. */
function assertAccess(interaction, level = 'everyone') {
  const check = ACCESS[level];
  if (!check) throw new Error(`Niveau d'accès inconnu : ${level}`);
  if (!check(interaction)) {
    throw new UserError("Vous n'avez pas la permission d'utiliser cette commande.");
  }
}

/** Refuse l'accès aux membres présents dans la blacklist interne. */
async function assertNotBlacklisted(interaction) {
  if (await blacklist.isBlacklisted(interaction.guildId, interaction.user.id)) {
    throw new UserError("Votre accès à cette fonctionnalité est restreint.");
  }
}

/** Vérifie que le bot possède les permissions requises sur un serveur ou un salon. */
function assertBotPermissions(target, permissions) {
  const me = target.guild?.members.me ?? target.members?.me;
  if (!me) throw new UserError('Le bot est introuvable sur ce serveur.');

  const granted = target.guild ? target.permissionsFor(me) : me.permissions;
  const missing = (granted ?? new PermissionsBitField()).missing(permissions);
  if (missing.length > 0) {
    const names = missing.map((name) => PERMISSION_LABELS[name] ?? name).join(', ');
    throw new UserError(`Il me manque des permissions : ${names}.`);
  }
}

/**
 * Contrôles de hiérarchie pour une action de modération sur un membre.
 * Le propriétaire du serveur n'est jamais soumis à la hiérarchie des rôles.
 */
function assertCanModerate(interaction, targetMember) {
  if (!targetMember) throw new UserError('Ce membre est introuvable sur le serveur.');

  const { guild, member: actor } = interaction;
  const me = guild.members.me;

  if (targetMember.id === interaction.user.id) throw new UserError('Vous ne pouvez pas vous cibler vous-même.');
  if (targetMember.id === me.id) throw new UserError('Je ne peux pas me cibler moi-même.');
  if (targetMember.id === guild.ownerId) throw new UserError('Le propriétaire du serveur ne peut pas être sanctionné.');

  const actorIsOwner = interaction.user.id === guild.ownerId;
  if (!actorIsOwner && actor.roles.highest.comparePositionTo(targetMember.roles.highest) <= 0) {
    throw new UserError('Ce membre a un rôle supérieur ou égal au vôtre.');
  }
  if (me.roles.highest.comparePositionTo(targetMember.roles.highest) <= 0) {
    throw new UserError("Mon rôle est inférieur ou égal à celui de ce membre.");
  }
}

module.exports = {
  memberHasRole,
  assertAccess,
  assertNotBlacklisted,
  assertBotPermissions,
  assertCanModerate,
};
