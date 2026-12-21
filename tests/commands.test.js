require('./setup');
const assert = require('node:assert');
const P = require('node:path').join(__dirname, '..', 'src') + '/';
const { Collection, PermissionsBitField, PermissionFlagsBits, MessageFlags } = require('discord.js');
const db = require(P + 'database/connection'); const env = require(P + 'config/env'); const C = require(P + 'config/constants');
const G = env.GUILD_ID; const ALL = new PermissionsBitField(PermissionsBitField.All);
const loader = require(P + 'handlers/loader'); const router = require(P + 'components/router');
const interactionCreate = require(P + 'events/interactionCreate'); const tickets = require(P + 'database/repositories/tickets');
let n = 0; const ok = (m) => console.log('  ok  ' + m);

(async () => {
  await db.query('TRUNCATE ticket_panels, tickets, blacklist, action_logs, guild_settings CASCADE');
  const client = { commands: new Collection(), systems: [], ws: { ping: 1 } }; loader.loadCommands(client); loader.loadSystems(client);

  // ---- /ticket
  const stored = new Map(); let edits = 0, tsent = 0;
  const pch = { id: '555555555555555555', isTextBased: () => true, guild: { id: G, members: { me: { permissions: ALL } } }, permissionsFor: () => ALL,
    send: async (p) => { tsent += 1; const m = { id: `pm${tsent}`, channelId: pch.id, edit: async (x) => { edits += 1; m.p = x; } }; m.p = p; stored.set(m.id, m); return m; },
    messages: { fetch: async (id) => { if (!stored.has(id)) { const e = new Error('x'); e.code = 10008; throw e; } return stored.get(id); }, delete: async (id) => stored.delete(id) } };
  client.channels = { fetch: async () => pch };
  const guild = { id: G, channels: { cache: new Collection() }, members: { me: { permissions: ALL } } };
  const mk = (group, sub, opts = {}, extra = {}) => { const out = []; return { out, client, guild, guildId: G, user: { id: 'adm', tag: 'a#1' }, replied: false, deferred: false,
    options: { getSubcommandGroup: () => group, getSubcommand: () => sub, getInteger: (k) => opts[k] ?? null, getString: (k) => opts[k] ?? null, getChannel: (k) => opts[k] ?? null,
      getRole: (k) => opts[k] ?? null, getBoolean: (k) => opts[k] ?? null },
    reply: async function (p) { this.replied = true; out.push(p); }, deferReply: async function () { this.deferred = true; }, editReply: async (p) => out.push(p), showModal: async (m) => out.push({ modal: m.toJSON() }), ...extra }; };
  const run = (i) => client.commands.get('ticket').execute(i, client);
  const text = (i) => JSON.stringify(i.out[0].embeds?.[0]?.toJSON?.() ?? i.out[0]);

  let i = mk('panel', 'creer', { salon: pch, titre: 'Support', description: 'Ouvrez un ticket', couleur: '#FFFFFF' }); await run(i);
  const panel = (await tickets.listPanels(G))[0]; assert.ok(panel && tsent === 1 && stored.get('pm1').p.components.length === 0);
  await assert.rejects(run(mk('panel', 'creer', { salon: pch, couleur: 'rouge' })), /Couleur invalide/);
  await assert.rejects(run(mk('panel', 'creer', { salon: pch, image: 'ftp://x' })), /http/);
  i = mk('categorie', 'ajouter', { panel: panel.id, nom: 'Coaching', bouton: 'Réserver', emoji: '🎫', style: 'secondary' }); await run(i);
  assert.ok(edits >= 1 && stored.get('pm1').p.components[0].toJSON().components[0].label === 'Réserver', 'le panneau est actualisé avec le bouton');
  await assert.rejects(run(mk('categorie', 'ajouter', { panel: panel.id, nom: 'X', bouton: 'X', emoji: 'pas-un-emoji' })), /Emoji invalide/);
  const cat = (await tickets.listCategories(panel.id))[0];
  await run(mk('categorie', 'modifier', { categorie: cat.id, bouton: 'Prendre RDV', fermeture_par_membre: false }));
  const c2 = await tickets.getCategory(cat.id); assert.strictEqual(c2.button_label, 'Prendre RDV'); assert.strictEqual(c2.member_can_close, false);
  await run(mk('staff', 'ajouter', { categorie: cat.id, role: { id: 'role1' } })); await assert.rejects(run(mk('staff', 'ajouter', { categorie: cat.id, role: { id: 'role1' } })), /déjà staff/);
  assert.deepStrictEqual((await tickets.getCategory(cat.id)).staff_role_ids, ['role1']);
  await run(mk('staff', 'retirer', { categorie: cat.id, role: { id: 'role1' } }));
  i = mk('categorie', 'message', { categorie: cat.id }); await run(i); assert.ok(i.out[0].modal.components.length === 3);
  i = mk('panel', 'texte', { panel: panel.id }); await run(i); assert.ok(i.out[0].modal.components.length === 2);
  i = mk('categorie', 'liste', { panel: panel.id }); await run(i); assert.ok(text(i).includes('Prendre RDV'));
  await run(mk('config', 'transcripts', { salon: { id: 'tr1' }, format: 'txt' })); assert.deepStrictEqual(await require(P + 'database/repositories/settings').get(G, 'ticket_config'), { transcriptChannel: 'tr1', format: 'txt' });
  // modal de messages (domaine ticket) : réservé aux admins
  const modal = (perm) => ({ guild, guildId: G, user: { id: 'adm', tag: 'a' }, memberPermissions: perm, fields: { getTextInputValue: (k) => ({ title: 'Bienvenue', message: 'Bonjour {user}', close: 'Fermé' }[k]) }, reply: async () => {} });
  await assert.rejects(router.dispatch({ ...modal(new PermissionsBitField()), customId: `ticket:welcome:${cat.id}`, isButton: () => false, isAnySelectMenu: () => false, isModalSubmit: () => true }, client), /permission/);
  await router.dispatch({ ...modal(new PermissionsBitField(PermissionFlagsBits.Administrator)), customId: `ticket:welcome:${cat.id}`, isButton: () => false, isAnySelectMenu: () => false, isModalSubmit: () => true }, client);
  assert.strictEqual((await tickets.getCategory(cat.id)).welcome_message, 'Bonjour {user}');
  // suppression de panneau : bouton de confirmation
  const delOut = []; await router.dispatch({ customId: `ticket:delpanel:${panel.id}`, guild, guildId: G, user: { id: 'adm', tag: 'a' }, memberPermissions: new PermissionsBitField(PermissionFlagsBits.Administrator), client, update: async (p) => delOut.push(p), isButton: () => true, isAnySelectMenu: () => false, isModalSubmit: () => false }, client);
  assert.strictEqual(await tickets.getPanel(panel.id), null);
  ok('/ticket : panneau, catégories, emoji/couleur/URL validés, staff, modals réservés aux admins, config transcriptions, suppression confirmée');

  // ---- Modération
  const rolePos = (p) => ({ position: p, comparePositionTo(o) { return this.position - o.position; } });
  const mkMember = (id, pos, perms = new PermissionsBitField(), extra = {}) => ({ id, roles: { highest: rolePos(pos), cache: new Collection(extra.roles ?? []) }, permissions: perms, moderatable: true, kickable: true, bannable: true,
    isCommunicationDisabled: () => false, timeout: async function (ms) { this.lastTimeout = ms; }, kick: async function () { this.kicked = true; }, user: { id, tag: id } });
  const target = mkMember('t1', 3); const adminT = mkMember('t2', 3, new PermissionsBitField(PermissionFlagsBits.Administrator)); const high = mkMember('t3', 50);
  const members = new Map([['t1', target], ['t2', adminT], ['t3', high], ['actor', mkMember('actor', 10)]]);
  const mg = { id: G, ownerId: 'owner', members: { me: { id: 'BOT', roles: { highest: rolePos(30) }, permissions: ALL, id2: 1 }, fetch: async (id) => { if (!members.has(id)) { const e = new Error('x'); e.code = 10007; throw e; } return members.get(id); } }, channels: { cache: new Collection() } };
  const banned = new Set();
  mg.members.ban = async (id) => { banned.add(id); };
  mg.members.unban = async (id) => { if (!banned.has(id)) { const e = new Error('Unknown Ban'); e.code = 10026; throw e; } banned.delete(id); };
  mg.bans = { fetch: async (id) => { if (!banned.has(id)) { const e = new Error('Unknown Ban'); e.code = 10026; throw e; } return {}; } };
  const modI = (name, opts, over = {}) => { const out = []; return { out, guild: mg, guildId: G, commandName: name, user: { id: 'actor', tag: 'actor#1' }, member: members.get('actor'), memberPermissions: new PermissionsBitField(), replied: false, deferred: false, client: { user: { id: 'BOT' } },
    options: { getUser: (k) => (opts[k] ? { id: opts[k], bot: false } : null), getString: (k) => opts[k] ?? null, getSubcommand: () => '' },
    deferReply: async function () { this.deferred = true; }, editReply: async (p) => out.push(p), reply: async (p) => out.push(p), followUp: async (p) => out.push(p),
    isAutocomplete: () => false, isChatInputCommand: () => true, isMessageComponent: () => false, isModalSubmit: () => false, ...over }; };
  const cmd = (name, opts, over) => { const i = modI(name, opts, over); return interactionCreate.execute(client, i).then(() => i); };
  const err = (i) => i.out.map((p) => p.embeds?.[0]?.toJSON?.().description).join(' ');

  let r = await cmd('timeout', { membre: 't1', duree: '10m' }, { memberPermissions: new PermissionsBitField(PermissionFlagsBits.Administrator) });
  assert.strictEqual(target.lastTimeout, 600000);
  r = await cmd('timeout', { membre: 't1', duree: '1h' }, { member: mkMember('actor', 10, new PermissionsBitField(), { roles: [[C.ROLES.TIMEOUT_MOD, {}]] }) }); assert.strictEqual(target.lastTimeout, 3600000);
  r = await cmd('timeout', { membre: 't1', duree: '1h' }); assert.match(err(r), /permission/); // sans le rôle autorisé
  r = await cmd('kick', { membre: 't1' }, { member: mkMember('actor', 10, new PermissionsBitField(), { roles: [[C.ROLES.TIMEOUT_MOD, {}]] }) }); assert.match(err(r), /permission/, 'le rôle supplémentaire ne peut pas /kick');
  r = await cmd('bl', { membre: 't1' }, { member: mkMember('actor', 10, new PermissionsBitField(), { roles: [[C.ROLES.TIMEOUT_MOD, {}]] }) }); assert.match(err(r), /permission/, '...ni /bl');
  const adm = { memberPermissions: new PermissionsBitField(PermissionFlagsBits.Administrator) };
  r = await cmd('timeout', { membre: 't3', duree: '10m' }, adm); assert.match(err(r), /supérieur ou égal/);
  r = await cmd('timeout', { membre: 't2', duree: '10m' }, adm); assert.match(err(r), /supérieur ou égal|administrateur/);
  r = await cmd('timeout', { membre: 't1', duree: '99d' }, adm); assert.match(err(r), /28 jours/);
  r = await cmd('timeout', { membre: 't1', duree: 'abc' }, adm); assert.match(err(r), /Durée invalide/);
  r = await cmd('timeout', { membre: 'actor', duree: '5m' }, adm); assert.match(err(r), /vous cibler/);
  r = await cmd('kick', { membre: 't1', raison: 'test' }, adm); assert.ok(target.kicked);
  r = await cmd('untimeout', { membre: 't1' }, adm); assert.match(err(r), /pas exclu/);
  target.isCommunicationDisabled = () => true; r = await cmd('untimeout', { membre: 't1' }, adm); assert.strictEqual(target.lastTimeout, null);
  r = await cmd('bl', { membre: 't1', raison: 'spam' }, adm); assert.ok(banned.has('t1'), '/bl bannit du serveur'); r = await cmd('bl', { membre: 't1' }, adm); assert.match(err(r), /déjà blacklisté et banni/);
  r = await cmd('listebl', {}, adm); assert.ok(r.out[0].embeds[0].toJSON().description.includes('t1'));
  // pagination (25 entrées)
  for (let k = 0; k < 24; k++) await require(P + 'database/repositories/blacklist').add({ guildId: G, userId: `9${k}`, authorId: 'a' });
  const view = await require(P + 'systems/moderation/blacklistView').buildPage(G, 1); assert.ok(view.embeds[0].toJSON().description.includes('page 2/3'));
  view.components[0].toJSON(); r = await cmd('unbl', { membre: 't1' }, adm); assert.ok(!banned.has('t1'), '/unbl débannit'); r = await cmd('unbl', { membre: 't1' }, adm); assert.match(err(r), /pas dans la blacklist/);
  // blacklist d'un ancien membre par identifiant, puis échec de bannissement : pas de blacklist orpheline
  r = await cmd('bl', { id: '123456789012345678' }, adm); assert.ok(banned.has('123456789012345678'), 'bannissement par identifiant (membre parti)');
  const realBan = mg.members.ban;
  mg.members.ban = async () => { const e = new Error('Missing Permissions'); e.code = 50013; throw e; };
  await cmd('bl', { id: '223456789012345679' }, adm); assert.ok(!(await require(P + 'database/repositories/blacklist').isBlacklisted(G, '223456789012345679')), 'ban impossible : aucune blacklist orpheline');
  mg.members.ban = realBan;
  assert.ok((await db.query("SELECT COUNT(*)::int n FROM action_logs WHERE action IN ('timeout','untimeout','kick','bl','unbl')")).rows[0].n >= 5);
  // Rôle modérateur : toute la modération, mais pas la configuration réservée aux administrateurs
  const modMember = () => mkMember('actor', 10, new PermissionsBitField(), { roles: [[C.ROLES.MOD, {}]] });
  members.get('t1').isCommunicationDisabled = () => false;
  r = await cmd('timeout', { membre: 't1', duree: '5m' }, { member: modMember() }); assert.strictEqual(target.lastTimeout, 300000);
  r = await cmd('untimeout', { membre: 't1' }, { member: modMember() }); assert.match(err(r), /pas exclu/, 'untimeout autorisé (refus métier, pas de refus de droits)');
  r = await cmd('bl', { membre: 't1', raison: 'x' }, { member: modMember() }); assert.match(err(r), /permission/, '/bl réservé aux administrateurs');
  r = await cmd('kick', { membre: 't1' }, { member: modMember() }); assert.match(err(r), /permission/, '/kick réservé aux administrateurs');
  await cmd('bl', { membre: 't1', raison: 'x' }, adm); // ajouté par un admin pour tester la suite
  r = await cmd('listebl', {}, { member: modMember() }); assert.ok(r.out[0].embeds[0].toJSON().description.includes('t1'));
  r = await cmd('unbl', { membre: 't1' }, { member: modMember() }); assert.match(err(r), /permission/, '/unbl réservé aux administrateurs (il débannit)'); assert.ok(banned.has('t1'));
  for (const name of ['kick', 'bl', 'unbl', 'logs', 'ticket', 'giveaway', 'antilinks', 'voice', 'stats', 'boosterrole', 'ping']) {
    r = await cmd(name, {}, { member: modMember() }); assert.match(err(r), /permission/, `/${name} reste réservé aux administrateurs`);
  }
  const lockCmd = client.commands.get('lock'), unlockCmd = client.commands.get('unlock');
  assert.strictEqual(lockCmd.access, 'moderator'); assert.strictEqual(unlockCmd.access, 'moderator');
  for (const name of ['listebl', 'lock', 'unlock']) assert.ok(client.commands.get(name).data.toJSON().default_member_permissions == null, `/${name} visible pour le rôle`);
  r = await cmd('lock', {}, { member: mkMember('actor', 10, new PermissionsBitField(), { roles: [[C.ROLES.TIMEOUT_MOD, {}]] }) }); assert.match(err(r), /permission/, 'le rôle timeout ne peut toujours pas /lock');
  ok('modération : droits (admin / rôle supplémentaire limité à timeout+untimeout), hiérarchie, durées, blacklist paginée, journalisation');
  await db.pool.end(); console.log('\nTESTS COMMANDES OK');
})().catch((e) => { console.error('ÉCHEC', e); process.exit(1); });
