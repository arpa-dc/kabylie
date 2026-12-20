'use strict';

const {
  SlashCommandBuilder, InteractionContextType, MessageFlags, PermissionFlagsBits, ChannelType,
  ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder,
} = require('discord.js');
const repo = require('../../database/repositories/tickets');
const settings = require('../../database/repositories/settings');
const panels = require('../../systems/tickets/panels');
const logs = require('../../systems/logs');
const { embed, notice } = require('../../utils/embeds');
const { button, row } = require('../../utils/buttons');
const { customId } = require('../../utils/customId');
const { UserError } = require('../../utils/errors');
const { TEXT_CHANNEL_TYPES, parseHexColor, isHttpUrl, isValidEmoji, truncate } = require('../../utils/discord');

const STYLE_CHOICES = [
  { name: 'Gris (recommandé)', value: 'secondary' },
  { name: 'Bleu', value: 'primary' },
  { name: 'Vert', value: 'success' },
  { name: 'Rouge', value: 'danger' },
];

const panelOption = (o) => o.setName('panel').setDescription('Panneau concerné').setRequired(true).setAutocomplete(true);
const categoryOption = (o) => o.setName('categorie').setDescription('Catégorie concernée').setRequired(true).setAutocomplete(true);

/** "aucun" efface une valeur facultative. */
const clearable = (value) => (value === null || value === undefined ? undefined : value.toLowerCase() === 'aucun' ? null : value);

function checkUrl(value, label) {
  if (value && !isHttpUrl(value)) throw new UserError(`${label} : l'adresse doit commencer par http:// ou https://.`);
}

function checkEmoji(emoji, style) {
  if (!emoji) return;
  if (!isValidEmoji(emoji)) throw new UserError('Emoji invalide. Utilisez un emoji Unicode ou un emoji du serveur (<:nom:id>).');
  button({ id: 'check:emoji', label: 'x', style, emoji: emoji.trim() }).toJSON();
}

function textInput(id, label, style, { value, max, placeholder, required = false } = {}) {
  const input = new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setRequired(required).setMaxLength(max);
  if (placeholder) input.setPlaceholder(placeholder);
  if (value) input.setValue(value);
  return new ActionRowBuilder().addComponents(input);
}

async function mustPanel(interaction, id) {
  const panel = await repo.getPanel(id);
  if (!panel || panel.guild_id !== interaction.guildId) throw new UserError('Panneau introuvable.');
  return panel;
}

async function mustCategory(interaction, id) {
  const category = await repo.getCategory(id);
  const panel = category ? await repo.getPanel(category.panel_id) : null;
  if (!category || panel?.guild_id !== interaction.guildId) throw new UserError('Catégorie introuvable.');
  return { category, panel };
}

async function audit(interaction, details) {
  await logs.log(interaction.guild, { action: 'ticket_config', authorId: interaction.user.id, details });
}

const reply = (interaction, description) =>
  interaction.reply({ embeds: [notice(description)], flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });

const handlers = {
  async 'panel.creer'(interaction, client) {
    const channel = interaction.options.getChannel('salon', true);
    const color = interaction.options.getString('couleur');
    const image = interaction.options.getString('image');
    const thumbnail = interaction.options.getString('miniature');
    if (color && parseHexColor(color) === null) throw new UserError('Couleur invalide. Format HEX, par exemple #FFFFFF.');
    checkUrl(image, 'Image');
    checkUrl(thumbnail, 'Miniature');

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const panel = await repo.createPanel({
      guildId: interaction.guildId,
      channelId: channel.id,
      title: interaction.options.getString('titre'),
      description: interaction.options.getString('description'),
      footer: interaction.options.getString('footer'),
      imageUrl: image,
      thumbnailUrl: thumbnail,
      color: color ? parseHexColor(color) : null,
    });
    try {
      await panels.publish(client, panel.id);
    } catch (error) {
      await repo.deletePanel(panel.id);
      throw error;
    }
    await audit(interaction, `Panneau #${panel.id} créé dans <#${channel.id}>`);
    await interaction.editReply({
      embeds: [notice(`Panneau #${panel.id} publié dans <#${channel.id}>. Ajoutez des catégories avec /ticket categorie ajouter.`)],
    });
  },

  async 'panel.modifier'(interaction, client) {
    const panel = await mustPanel(interaction, interaction.options.getInteger('panel', true));
    const color = interaction.options.getString('couleur');
    if (color && parseHexColor(color) === null) throw new UserError('Couleur invalide. Format HEX, par exemple #FFFFFF.');
    const image = clearable(interaction.options.getString('image'));
    const thumbnail = clearable(interaction.options.getString('miniature'));
    checkUrl(image, 'Image');
    checkUrl(thumbnail, 'Miniature');

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await repo.updatePanel(panel.id, {
      title: interaction.options.getString('titre') ?? undefined,
      description: interaction.options.getString('description') ?? undefined,
      footer: clearable(interaction.options.getString('footer')),
      image_url: image,
      thumbnail_url: thumbnail,
      color: color ? parseHexColor(color) : undefined,
    });
    await panels.publish(client, panel.id, interaction.options.getChannel('salon')?.id);
    await audit(interaction, `Panneau #${panel.id} modifié`);
    await interaction.editReply({ embeds: [notice(`Le panneau #${panel.id} a été mis à jour.`)] });
  },

  async 'panel.texte'(interaction) {
    const panel = await mustPanel(interaction, interaction.options.getInteger('panel', true));
    await interaction.showModal(
      new ModalBuilder()
        .setCustomId(customId('ticket', 'paneltext', panel.id))
        .setTitle('Texte du panneau')
        .addComponents(
          textInput('title', 'Titre', TextInputStyle.Short, { value: panel.title, max: 256 }),
          textInput('description', 'Description', TextInputStyle.Paragraph, { value: panel.description, max: 4000 }),
        ),
    );
  },

  async 'panel.publier'(interaction, client) {
    const panel = await mustPanel(interaction, interaction.options.getInteger('panel', true));
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const message = await panels.publish(client, panel.id, interaction.options.getChannel('salon')?.id);
    await interaction.editReply({ embeds: [notice(`Panneau #${panel.id} publié : <#${message.channelId}>.`)] });
  },

  async 'panel.supprimer'(interaction) {
    const panel = await mustPanel(interaction, interaction.options.getInteger('panel', true));
    await interaction.reply({
      embeds: [notice(`Supprimer le panneau #${panel.id} et toutes ses catégories ? Les tickets déjà ouverts ne sont pas touchés.`)],
      components: [row(button({ id: customId('ticket', 'delpanel', panel.id), label: 'Confirmer la suppression', style: 'danger' }))],
      flags: MessageFlags.Ephemeral,
    });
  },

  async 'panel.liste'(interaction) {
    const list = await repo.listPanels(interaction.guildId);
    const description = list.length
      ? list.map((p) => `**#${p.id}** · ${truncate(p.title, 60)} · ${p.categories} catégorie(s) · ${p.channel_id ? `<#${p.channel_id}>` : 'non publié'}`).join('\n')
      : 'Aucun panneau.';
    await interaction.reply({ embeds: [embed({ title: 'Panneaux de tickets', description })], flags: MessageFlags.Ephemeral });
  },

  async 'categorie.ajouter'(interaction, client) {
    const panel = await mustPanel(interaction, interaction.options.getInteger('panel', true));
    if ((await repo.countCategories(panel.id)) >= 25) throw new UserError('Un panneau ne peut pas contenir plus de 25 catégories.');

    const style = interaction.options.getString('style') ?? 'secondary';
    const emoji = interaction.options.getString('emoji');
    checkEmoji(emoji, style);

    const category = await repo.createCategory(panel.id, {
      name: interaction.options.getString('nom', true).trim(),
      buttonLabel: interaction.options.getString('bouton', true).trim(),
      buttonEmoji: emoji?.trim() || null,
      buttonStyle: style,
      discordCategoryId: interaction.options.getChannel('categorie_discord')?.id,
      nameTemplate: interaction.options.getString('modele_nom'),
    });
    await panels.refresh(client, panel.id);
    await audit(interaction, `Catégorie « ${category.name} » (#${category.id}) ajoutée au panneau #${panel.id}`);
    await reply(interaction, `Catégorie #${category.id} créée. Définissez les rôles du staff avec /ticket staff ajouter.`);
  },

  async 'categorie.modifier'(interaction, client) {
    const { category, panel } = await mustCategory(interaction, interaction.options.getInteger('categorie', true));
    const style = interaction.options.getString('style') ?? category.button_style;
    const emoji = clearable(interaction.options.getString('emoji'));
    checkEmoji(emoji, style);

    await repo.updateCategory(category.id, {
      name: interaction.options.getString('nom')?.trim(),
      button_label: interaction.options.getString('bouton')?.trim(),
      button_emoji: emoji,
      button_style: interaction.options.getString('style') ?? undefined,
      discord_category_id: interaction.options.getChannel('categorie_discord')?.id,
      channel_name_template: interaction.options.getString('modele_nom') ?? undefined,
      member_can_close: interaction.options.getBoolean('fermeture_par_membre') ?? undefined,
    });
    await panels.refresh(client, panel.id);
    await audit(interaction, `Catégorie « ${category.name} » (#${category.id}) modifiée`);
    await reply(interaction, `La catégorie #${category.id} a été mise à jour.`);
  },

  async 'categorie.message'(interaction) {
    const { category } = await mustCategory(interaction, interaction.options.getInteger('categorie', true));
    await interaction.showModal(
      new ModalBuilder()
        .setCustomId(customId('ticket', 'welcome', category.id))
        .setTitle('Messages de la catégorie')
        .addComponents(
          textInput('title', "Titre de l'accueil", TextInputStyle.Short, { value: category.welcome_title, max: 256 }),
          textInput('message', "Message d'accueil", TextInputStyle.Paragraph, {
            value: category.welcome_message,
            max: 2000,
            placeholder: 'Variables : {user}, {category}, {staff}',
          }),
          textInput('close', 'Message de fermeture', TextInputStyle.Paragraph, { value: category.close_message, max: 1000 }),
        ),
    );
  },

  async 'categorie.supprimer'(interaction, client) {
    const { category, panel } = await mustCategory(interaction, interaction.options.getInteger('categorie', true));
    await repo.deleteCategory(category.id);
    await panels.refresh(client, panel.id);
    await audit(interaction, `Catégorie « ${category.name} » (#${category.id}) supprimée`);
    await reply(interaction, `La catégorie « ${category.name} » a été supprimée.`);
  },

  async 'categorie.liste'(interaction) {
    const panel = await mustPanel(interaction, interaction.options.getInteger('panel', true));
    const list = await repo.listCategories(panel.id);
    const description = list.length
      ? list
          .map((c) => {
            const staff = c.staff_role_ids.length ? c.staff_role_ids.map((id) => `<@&${id}>`).join(' ') : 'aucun rôle staff';
            return `**#${c.id}** · ${truncate(c.name, 50)} · bouton « ${truncate(c.button_label, 30)} »\n${staff} · fermeture par le membre : ${c.member_can_close ? 'oui' : 'non'}`;
          })
          .join('\n\n')
      : 'Aucune catégorie.';
    await interaction.reply({ embeds: [embed({ title: `Catégories du panneau #${panel.id}`, description })], flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  },

  async 'staff.ajouter'(interaction) {
    const { category } = await mustCategory(interaction, interaction.options.getInteger('categorie', true));
    const role = interaction.options.getRole('role', true);
    if (!(await repo.addStaffRole(category.id, role.id))) throw new UserError('Ce rôle est déjà staff de cette catégorie.');
    await audit(interaction, `Rôle <@&${role.id}> ajouté au staff de « ${category.name} »`);
    await reply(interaction, `<@&${role.id}> gère désormais les tickets « ${category.name} ». S'applique aux nouveaux tickets.`);
  },

  async 'staff.retirer'(interaction) {
    const { category } = await mustCategory(interaction, interaction.options.getInteger('categorie', true));
    const role = interaction.options.getRole('role', true);
    if (!(await repo.removeStaffRole(category.id, role.id))) throw new UserError("Ce rôle n'est pas staff de cette catégorie.");
    await audit(interaction, `Rôle <@&${role.id}> retiré du staff de « ${category.name} »`);
    await reply(interaction, `<@&${role.id}> ne gère plus les tickets « ${category.name} ».`);
  },

  async 'config.transcripts'(interaction) {
    const channel = interaction.options.getChannel('salon');
    const format = interaction.options.getString('format');
    const current = (await settings.get(interaction.guildId, 'ticket_config', {})) ?? {};
    if (channel) current.transcriptChannel = channel.id;
    if (format) current.format = format;
    if (!channel && !format) {
      return reply(interaction, `Salon des transcriptions : ${current.transcriptChannel ? `<#${current.transcriptChannel}>` : 'aucun'}. Format : ${current.format === 'txt' ? 'TXT' : 'HTML'}.`);
    }
    await settings.set(interaction.guildId, 'ticket_config', current);
    await audit(interaction, 'Configuration des transcriptions modifiée');
    return reply(interaction, `Transcriptions : ${current.transcriptChannel ? `<#${current.transcriptChannel}>` : 'aucun salon'} · format ${current.format === 'txt' ? 'TXT' : 'HTML'}.`);
  },
};

module.exports = {
  access: 'admin',
  data: new SlashCommandBuilder()
    .setName('ticket')
    .setDescription('Configure le système de tickets.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setContexts(InteractionContextType.Guild)
    .addSubcommandGroup((g) =>
      g
        .setName('panel')
        .setDescription('Panneaux de tickets.')
        .addSubcommand((s) =>
          s
            .setName('creer')
            .setDescription('Crée et publie un panneau.')
            .addChannelOption((o) => o.setName('salon').setDescription('Salon de publication').addChannelTypes(...TEXT_CHANNEL_TYPES).setRequired(true))
            .addStringOption((o) => o.setName('titre').setDescription('Titre').setMaxLength(256))
            .addStringOption((o) => o.setName('description').setDescription('Description (utilisez /ticket panel texte pour plusieurs lignes)').setMaxLength(2000))
            .addStringOption((o) => o.setName('couleur').setDescription('Couleur HEX (blanc par défaut)').setMaxLength(7))
            .addStringOption((o) => o.setName('footer').setDescription('Texte du footer').setMaxLength(200))
            .addStringOption((o) => o.setName('image').setDescription("Adresse d'une image").setMaxLength(500))
            .addStringOption((o) => o.setName('miniature').setDescription("Adresse d'une miniature").setMaxLength(500)),
        )
        .addSubcommand((s) =>
          s
            .setName('modifier')
            .setDescription('Modifie un panneau. Écrivez « aucun » pour effacer footer, image ou miniature.')
            .addIntegerOption(panelOption)
            .addStringOption((o) => o.setName('titre').setDescription('Titre').setMaxLength(256))
            .addStringOption((o) => o.setName('description').setDescription('Description').setMaxLength(2000))
            .addStringOption((o) => o.setName('couleur').setDescription('Couleur HEX').setMaxLength(7))
            .addStringOption((o) => o.setName('footer').setDescription('Footer').setMaxLength(200))
            .addStringOption((o) => o.setName('image').setDescription('Image').setMaxLength(500))
            .addStringOption((o) => o.setName('miniature').setDescription('Miniature').setMaxLength(500))
            .addChannelOption((o) => o.setName('salon').setDescription('Déplacer le panneau dans ce salon').addChannelTypes(...TEXT_CHANNEL_TYPES)),
        )
        .addSubcommand((s) => s.setName('texte').setDescription('Modifie le titre et la description (plusieurs lignes).').addIntegerOption(panelOption))
        .addSubcommand((s) =>
          s
            .setName('publier')
            .setDescription('Republie ou met à jour le message du panneau.')
            .addIntegerOption(panelOption)
            .addChannelOption((o) => o.setName('salon').setDescription('Autre salon').addChannelTypes(...TEXT_CHANNEL_TYPES)),
        )
        .addSubcommand((s) => s.setName('supprimer').setDescription('Supprime un panneau.').addIntegerOption(panelOption))
        .addSubcommand((s) => s.setName('liste').setDescription('Liste les panneaux.')),
    )
    .addSubcommandGroup((g) =>
      g
        .setName('categorie')
        .setDescription('Catégories de tickets (un bouton par catégorie).')
        .addSubcommand((s) =>
          s
            .setName('ajouter')
            .setDescription('Ajoute une catégorie à un panneau.')
            .addIntegerOption(panelOption)
            .addStringOption((o) => o.setName('nom').setDescription('Nom de la catégorie').setRequired(true).setMaxLength(100))
            .addStringOption((o) => o.setName('bouton').setDescription('Texte du bouton').setRequired(true).setMaxLength(80))
            .addStringOption((o) => o.setName('emoji').setDescription('Emoji du bouton (facultatif)').setMaxLength(64))
            .addStringOption((o) => o.setName('style').setDescription('Style du bouton').addChoices(...STYLE_CHOICES))
            .addChannelOption((o) => o.setName('categorie_discord').setDescription('Catégorie Discord où créer les tickets').addChannelTypes(ChannelType.GuildCategory))
            .addStringOption((o) => o.setName('modele_nom').setDescription('Nom des salons : {user}, {id}, {category}').setMaxLength(50)),
        )
        .addSubcommand((s) =>
          s
            .setName('modifier')
            .setDescription('Modifie une catégorie. Écrivez « aucun » pour effacer l\'emoji.')
            .addIntegerOption(categoryOption)
            .addStringOption((o) => o.setName('nom').setDescription('Nom').setMaxLength(100))
            .addStringOption((o) => o.setName('bouton').setDescription('Texte du bouton').setMaxLength(80))
            .addStringOption((o) => o.setName('emoji').setDescription('Emoji du bouton').setMaxLength(64))
            .addStringOption((o) => o.setName('style').setDescription('Style du bouton').addChoices(...STYLE_CHOICES))
            .addChannelOption((o) => o.setName('categorie_discord').setDescription('Catégorie Discord').addChannelTypes(ChannelType.GuildCategory))
            .addStringOption((o) => o.setName('modele_nom').setDescription('Nom des salons : {user}, {id}, {category}').setMaxLength(50))
            .addBooleanOption((o) => o.setName('fermeture_par_membre').setDescription('Le membre peut-il fermer son ticket ?')),
        )
        .addSubcommand((s) => s.setName('message').setDescription("Modifie les messages d'accueil et de fermeture.").addIntegerOption(categoryOption))
        .addSubcommand((s) => s.setName('supprimer').setDescription('Supprime une catégorie.').addIntegerOption(categoryOption))
        .addSubcommand((s) => s.setName('liste').setDescription("Liste les catégories d'un panneau.").addIntegerOption(panelOption)),
    )
    .addSubcommandGroup((g) =>
      g
        .setName('staff')
        .setDescription('Rôles du staff par catégorie.')
        .addSubcommand((s) => s.setName('ajouter').setDescription('Ajoute un rôle staff.').addIntegerOption(categoryOption).addRoleOption((o) => o.setName('role').setDescription('Rôle').setRequired(true)))
        .addSubcommand((s) => s.setName('retirer').setDescription('Retire un rôle staff.').addIntegerOption(categoryOption).addRoleOption((o) => o.setName('role').setDescription('Rôle').setRequired(true))),
    )
    .addSubcommandGroup((g) =>
      g
        .setName('config')
        .setDescription('Configuration générale.')
        .addSubcommand((s) =>
          s
            .setName('transcripts')
            .setDescription('Salon et format des transcriptions.')
            .addChannelOption((o) => o.setName('salon').setDescription('Salon où envoyer les transcriptions').addChannelTypes(...TEXT_CHANNEL_TYPES))
            .addStringOption((o) => o.setName('format').setDescription('Format').addChoices({ name: 'HTML', value: 'html' }, { name: 'TXT', value: 'txt' })),
        ),
    ),

  async autocomplete(interaction) {
    const focused = interaction.options.getFocused(true);
    const typed = String(focused.value).toLowerCase();
    let choices = [];

    if (focused.name === 'panel') {
      choices = (await repo.listPanels(interaction.guildId)).map((p) => ({ name: truncate(`#${p.id} · ${p.title}`, 100), value: p.id }));
    } else if (focused.name === 'categorie') {
      choices = (await repo.listGuildCategories(interaction.guildId)).map((c) => ({
        name: truncate(`#${c.id} · ${c.panel_title} › ${c.name}`, 100),
        value: c.id,
      }));
    }
    await interaction.respond(choices.filter((c) => c.name.toLowerCase().includes(typed)).slice(0, 25));
  },

  async execute(interaction, client) {
    const key = `${interaction.options.getSubcommandGroup()}.${interaction.options.getSubcommand()}`;
    const handler = handlers[key];
    if (!handler) throw new UserError('Sous-commande inconnue.');
    await handler(interaction, client);
  },
};
