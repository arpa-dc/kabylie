require('./setup');
const assert = require('node:assert');
const P = require('node:path').join(__dirname, '..', 'src') + '/';
const { Collection, PermissionsBitField, MessageFlags } = require('discord.js');
const db = require(P + 'database/connection');
const C = require(P + 'config/constants');
const env = require(P + 'config/env');
const { UserError } = require(P + 'utils/errors');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
const ok = (name) => { passed += 1; console.log('  ok  ' + name); };
const G = env.GUILD_ID;
const ALL = new PermissionsBitField(PermissionsBitField.All);

function makeGuild() {
  const guild = { id: G, ownerId: 'owner', roles: { cache: new Collection(), everyone: { id: G }, fetch: async (id) => guild.roles.cache.get(id) ?? null },
    channels: { cache: new Collection() }, members: { cache: new Collection() }, name: 'kabylie' };
  guild.members.me = { id: 'BOT', roles: { highest: { position: 20 } }, permissions: ALL };
  guild.members.fetch = async (id) => { const m = guild.members.cache.get(id); if (!m) { const e = new Error('Unknown Member'); e.code = 10007; throw e; } return m; };
  guild.channels.fetch = async (id) => guild.channels.cache.get(id) ?? null;
  return guild;
}
const chanBase = (guild, id, extra = {}) => ({ id, guild, name: id, permissionsFor: () => ALL, members: new Collection(), ...extra });

(async () => {
  await db.query('TRUNCATE guild_settings, persistent_messages, booster_roles, giveaways, ticket_panels, tickets, blacklist, temp_voice_channels, antilinks_config, locked_channels, action_logs, scheduled_tasks CASCADE');

  // ===== Anti-liens : détection =====
  const { findViolation, extractHosts, normalizeDomain } = require(P + 'systems/antiLinks/detect');
  const bad = ['https://evil.com/x', 'va sur www.test.fr', 'discord.gg/abc123', 'DISCORD.GG/abc', 'bit.ly/xyz', 'hxxps://a.b.com', 'exemple[.]com', 'exemple(dot)xyz', 'ｅｘａｍｐｌｅ.com', 'check t.co/abc', 'exa\u200Bmple.com', 'http://user:pw@1.2.3.4.com/x', 'voir mon site.io'];
  for (const text of bad) assert.ok(findViolation(text, []), `devrait être détecté : ${text}`);
  const good = ['bonjour tout le monde', 'Salut.Me voilà', 'ok.fr merci', 'mail: john@gmail.com', 'version 1.2.3', 'fichier.png', 'fin de phrase.Ca va ?', '3.5 euros', "c'est ça.merci"];
  for (const text of good) assert.strictEqual(findViolation(text, []), null, `faux positif : ${text}`);
  assert.strictEqual(findViolation('https://www.youtube.com/watch?v=1 et m.youtube.com', ['youtube.com']), null);
  assert.ok(findViolation('https://notyoutube.com', ['youtube.com']), 'notyoutube.com ne doit pas passer');
  assert.ok(findViolation('https://youtube.com.evil.org', ['youtube.com']));
  assert.strictEqual(normalizeDomain('https://Sub.Exemple.com/path'), 'sub.exemple.com');
  assert.strictEqual(normalizeDomain('pas un domaine'), null);
  ok('anti-liens : détection (13 liens détectés, 9 faux positifs évités, liste blanche stricte)');

  // ===== Anti-liens : traitement d'un message =====
  const antiLinks = require(P + 'systems/antiLinks');
  const guild = makeGuild();
  const calls = { del: 0, timeout: [], dm: 0 };
  const member = { id: 'u1', user: { tag: 'u#1', bot: false }, moderatable: true, permissions: new PermissionsBitField(), roles: { cache: new Collection() },
    timeout: async (ms) => { calls.timeout.push(ms); }, send: async () => { calls.dm += 1; } };
  const mkMsg = (id, content, over = {}) => ({ id, guild, channelId: 'chan', channel: { parentId: null, parent: null }, author: { id: 'u1', bot: false }, member, content,
    partial: false, webhookId: null, system: false, delete: async () => { calls.del += 1; }, ...over });
  const client = { user: { id: 'BOT' }, guilds: { cache: new Collection([[G, guild]]) } };
  await antiLinks.handleMessage(client, mkMsg('m1', 'regarde https://evil.com'));
  await antiLinks.handleMessage(client, mkMsg('m1', 'regarde https://evil.com')); // même message : édition/doublon
  assert.deepStrictEqual([calls.del, calls.timeout, calls.dm], [1, [60000], 1]);
  await antiLinks.handleMessage(client, mkMsg('m2', 'texte normal'));
  await antiLinks.handleMessage(client, mkMsg('m3', 'https://evil.com', { author: { id: 'b', bot: true } }));
  await antiLinks.handleMessage(client, mkMsg('m4', 'https://evil.com', { webhookId: '1' }));
  member.permissions = new PermissionsBitField(PermissionsBitField.Flags.Administrator);
  await antiLinks.handleMessage(client, mkMsg('m5', 'https://evil.com'));
  member.permissions = new PermissionsBitField();
  assert.strictEqual(calls.del, 1);
  const repoAL = require(P + 'database/repositories/antilinks');
  await repoAL.addToList(G, 'channels', 'chan'); antiLinks.invalidateConfig();
  await antiLinks.handleMessage(client, mkMsg('m6', 'https://evil.com'));
  await repoAL.removeFromList(G, 'channels', 'chan'); await repoAL.setEnabled(G, false); antiLinks.invalidateConfig();
  await antiLinks.handleMessage(client, mkMsg('m7', 'https://evil.com'));
  assert.strictEqual(calls.del, 1);
  assert.strictEqual((await db.query("SELECT 1 FROM action_logs WHERE action='antilinks'")).rowCount, 1);
  await repoAL.setEnabled(G, true); antiLinks.invalidateConfig();
  ok('anti-liens : 1 sanction par message, bots/webhooks/admins/salons exemptés, désactivation, journalisation');

  // ===== Panneaux permanents : jamais de doublon =====
  const { upsertPanel } = require(P + 'utils/panels');
  const store = new Map(); let seq = 0, sends = 0;
  const pchan = chanBase(guild, 'pchan', { isTextBased: () => true });
  pchan.messages = {
    fetch: async (arg) => {
      if (typeof arg === 'string') { if (!store.has(arg)) { const e = new Error('Unknown Message'); e.code = 10008; throw e; } return store.get(arg); }
      return new Collection([...store.entries()].reverse());
    } };
  pchan.send = async (p) => { await sleep(30); sends += 1; const m = { id: `msg${++seq}`, author: { id: 'BOT' }, embeds: p.embeds.map((e) => e.toJSON()), edit: async function (np) { this.embeds = np.embeds.map((e) => e.toJSON()); }, delete: async () => store.delete(m.id) }; store.set(m.id, m); return m; };
  const pclient = { user: { id: 'BOT' }, channels: { fetch: async () => pchan } };
  const payload = { embeds: [require(P + 'utils/embeds').embed({ title: 'PANNEAU' })] };
  const opts = { key: 'k1', channelId: 'pchan', payload, matches: (m) => m.embeds[0]?.title === 'PANNEAU' };
  const [r1, r2] = await Promise.all([upsertPanel(pclient, opts), upsertPanel(pclient, opts)]);
  assert.strictEqual(sends, 1); assert.ok((r1 === null) !== (r2 === null), 'un seul des deux appels concurrents publie');
  await upsertPanel(pclient, opts); assert.strictEqual(sends, 1, 'modifie sans recréer');
  store.clear(); await upsertPanel(pclient, opts); assert.strictEqual(sends, 2, 'recrée si supprimé');
  await db.query("DELETE FROM persistent_messages WHERE key='k1'"); await upsertPanel(pclient, opts);
  assert.strictEqual(sends, 2, 'adopte le message existant si la base a été perdue');
  ok('panneaux : concurrence sans doublon, édition, recréation après suppression, adoption après perte de base');

  // ===== Panneau en mode « nouveau message » =====
  store.clear(); await db.query("DELETE FROM persistent_messages WHERE key='k2'"); sends = 0;
  const ropts = { key: 'k2', channelId: 'pchan', payload, matches: (m) => m.embeds[0]?.title === 'PANNEAU', replace: true };
  const first = await upsertPanel(pclient, ropts); assert.strictEqual(sends, 1);
  const second = await upsertPanel(pclient, ropts);
  assert.strictEqual(sends, 2, 'un nouveau message est envoyé'); assert.notStrictEqual(first.id, second.id);
  assert.ok(!store.has(first.id) && store.has(second.id) && store.size === 1, "l'ancien est supprimé, un seul panneau reste");
  store.set('old-dup', { id: 'old-dup', author: { id: 'BOT' }, embeds: [{ title: 'PANNEAU' }], delete: async () => store.delete('old-dup') });
  const third = await upsertPanel(pclient, ropts); assert.strictEqual(store.size, 1, 'les anciens doublons éventuels sont nettoyés'); assert.ok(store.has(third.id));
  const both = await Promise.all([upsertPanel(pclient, ropts), upsertPanel(pclient, ropts)]);
  assert.ok(both.filter(Boolean).length === 1 && store.size === 1, 'deux actualisations simultanées : un seul nouveau message');
  ok('panneau stats : nouveau message à chaque actualisation, ancien supprimé, jamais deux panneaux');

  // ===== Verrouillage de salon =====
  const channelLock = require(P + 'systems/moderation/channelLock');
  const lg = makeGuild(); lg.roles.cache.set(C.ROLES.TIMEOUT_MOD, { id: C.ROLES.TIMEOUT_MOD });
  const ow = new Map();
  const mkOw = (id) => ({ id, allow: new Set(), deny: new Set(), delete: async () => ow.delete(id) });
  const view = (o) => ({ id: o.id, allow: { has: (f) => o.allow.has(f), get bitfield() { return BigInt(o.allow.size); } }, deny: { has: (f) => o.deny.has(f), get bitfield() { return BigInt(o.deny.size); } }, delete: o.delete });
  const lchan = chanBase(lg, 'lchan', { type: 0 });
  lchan.permissionOverwrites = { cache: { get: (id) => (ow.has(id) ? view(ow.get(id)) : undefined) },
    edit: async (target, flags) => { const o = ow.get(target.id) ?? mkOw(target.id); ow.set(target.id, o);
      for (const [f, v] of Object.entries(flags)) { o.allow.delete(f); o.deny.delete(f); if (v === true) o.allow.add(f); if (v === false) o.deny.add(f); } } };
  const o0 = mkOw(G); o0.allow.add('SendMessages'); o0.deny.add('AddReactions'); ow.set(G, o0);
  await channelLock.lock(lchan, 'admin1');
  assert.ok(ow.get(G).deny.has('SendMessages') && ow.get(C.ROLES.TIMEOUT_MOD).allow.has('SendMessages') && ow.get('BOT').allow.has('SendMessages'));
  await assert.rejects(channelLock.lock(lchan, 'admin1'), /déjà verrouillé/);
  await channelLock.unlock(lchan);
  assert.ok(ow.get(G).allow.has('SendMessages'), 'SendMessages d\'origine restauré');
  assert.ok(ow.get(G).deny.has('AddReactions'), 'configuration personnalisée intacte');
  assert.ok(!ow.has(C.ROLES.TIMEOUT_MOD) && !ow.has('BOT'), 'overwrites ajoutés puis retirés');
  await assert.rejects(channelLock.unlock(lchan), /pas été verrouillé/);
  ok('lock/unlock : permissions d\'origine restaurées, configuration personnalisée préservée, doublons refusés');

  // ===== Giveaways =====
  const gwRepo = require(P + 'database/repositories/giveaways');
  const gw = require(P + 'systems/giveaways/service');
  const gg = makeGuild(); for (const id of ['a', 'b', 'c', 'd', 'e']) gg.members.cache.set(id, { id, user: { bot: false } });
  const sent = []; const msgs = new Map();
  const gchan = chanBase(gg, 'gch', { type: 0, isTextBased: () => true });
  gchan.send = async (p) => { const m = { id: `g${msgs.size + 1}`, edit: async (np) => { m.last = np; } }; msgs.set(m.id, m); sent.push(p); return m; };
  gchan.messages = { fetch: async (id) => msgs.get(id) };
  const gclient = { guilds: { cache: new Collection([[G, gg]]) }, channels: { cache: new Collection([['gch', gchan]]), fetch: async () => gchan } };
  const inter = { guildId: G, guild: gg, user: { id: 'host' } };
  const g1 = await gw.create(inter, { channel: gchan, prize: 'Nitro', description: null, winnerCount: 2, durationMs: 60000 });
  for (const u of ['a', 'b', 'c', 'ghost']) await gwRepo.addEntry(g1.id, u);
  assert.strictEqual(await gwRepo.addEntry(g1.id, 'a'), false, 'participation unique');
  assert.strictEqual(await gwRepo.removeEntry(g1.id, 'c'), true); await gwRepo.addEntry(g1.id, 'c');
  const ends = await Promise.all([gw.end(gclient, g1.id), gw.end(gclient, g1.id), gw.end(gclient, g1.id)]);
  assert.strictEqual(ends.filter(Boolean).length, 1, 'un seul appel termine le giveaway');
  const done = await gwRepo.getById(g1.id);
  assert.strictEqual(done.status, 'ended'); assert.strictEqual(done.winners.length, 2); assert.ok(!done.winners.includes('ghost')); assert.ok(done.announced);
  assert.strictEqual(sent.filter((p) => p.content?.includes('Félicitations')).length, 1, 'une seule annonce');
  const rr = await gw.reroll(gclient, inter, done, 1);
  assert.strictEqual(rr.length, 1); assert.ok(!done.winners.includes(rr[0]), 'le reroll exclut les anciens gagnants');
  const g2 = await gw.create(inter, { channel: gchan, prize: 'Lot 2', winnerCount: 1, durationMs: 60000 });
  await db.query("UPDATE giveaways SET ends_at = NOW() - INTERVAL '1 second' WHERE id=$1", [g2.id]);
  await gw.processDue(gclient);
  assert.strictEqual((await gwRepo.getById(g2.id)).status, 'ended'); assert.ok(sent.some((p) => p.content?.includes('Aucun participant valide')));
  const g3 = await gw.create(inter, { channel: gchan, prize: 'Lot 3', winnerCount: 1, durationMs: 60000 });
  await gw.cancel(gclient, inter, g3.id); await assert.rejects(gw.cancel(gclient, inter, g3.id), UserError);
  assert.ok(msgs.get(g3.message_id ?? 'g3').last.components[0].toJSON().components[0].disabled);
  ok('giveaways : participation unique, fin concurrente = 1 seule exécution, gagnants présents, reroll, échéance auto, annulation');

  // ===== Rôles boosters =====
  const boost = require(P + 'systems/boosterRoles');
  const bg = makeGuild(); bg.roles.cache.set(C.ROLES.BOOSTER_ANCHOR, { id: C.ROLES.BOOSTER_ANCHOR, position: 5, name: 'ancre' });
  let created = 0; const positions = [];
  bg.roles.create = async ({ name, color }) => { await sleep(20); created += 1; const role = { id: `role${created}`, name, color, setPosition: async (p) => positions.push(p), delete: async () => bg.roles.cache.delete(role.id) }; bg.roles.cache.set(role.id, role); return role; };
  const booster = { id: 'u1', user: { tag: 'u#1' }, premiumSince: new Date(), roles: { add: async () => {} } };
  const plain = { id: 'u2', user: { tag: 'u#2' }, premiumSince: null, roles: { add: async () => {} } };
  bg.members.cache.set('u1', booster); bg.members.cache.set('u2', plain);
  const mkModal = (userId, name, color) => { const log = []; return { log, guild: bg, guildId: G, user: { id: userId }, fields: { getTextInputValue: (k) => (k === 'name' ? name : color) },
    deferReply: async () => log.push('defer'), editReply: async (p) => log.push(p) }; };
  const [m1, m2] = [mkModal('u1', 'Mon Rôle', '#FF00AA'), mkModal('u1', 'Autre', '#00FF00')];
  const res = await Promise.allSettled([boost.components.modal(m1, ['modal']), boost.components.modal(m2, ['modal'])]);
  assert.strictEqual(res.filter((r) => r.status === 'fulfilled').length, 1, 'un seul rôle malgré deux envois simultanés');
  assert.strictEqual(res.find((r) => r.status === 'rejected').reason.message.includes('déjà un rôle'), true);
  assert.deepStrictEqual(positions, [6], 'rôle placé juste au-dessus du rôle de référence');
  assert.strictEqual((await db.query('SELECT color FROM booster_roles WHERE user_id=$1', ['u1'])).rows[0].color, '#FF00AA');
  await assert.rejects(boost.components.modal(mkModal('u2', 'Test', '#FFFFFF'), ['modal']), /réservée aux boosters/);
  await assert.rejects(boost.components.modal(mkModal('u1', '@everyone', '#FFFFFF'), ['modal']), UserError);
  bg.members.me.roles.highest.position = 6; // bot trop bas dans la hiérarchie
  booster.premiumSince = new Date(); await db.query('DELETE FROM booster_roles');
  await assert.rejects(boost.components.modal(mkModal('u1', 'Nom', 'zzz'), ['modal']), /Couleur invalide/);
  await assert.rejects(boost.components.modal(mkModal('u1', 'Nom valide', '#123456'), ['modal']), /hiérarchie/);
  bg.members.me.roles.highest.position = 20;
  // perte du boost : politique supprimer / conserver
  const rowU1 = { user_id: 'u1' };
  await boost.components.modal(mkModal('u1', 'Retour', '#123456'), ['modal']);
  booster.premiumSince = null; booster.guild = bg;
  await require(P + 'database/repositories/settings').set(G, 'booster_policy', 'keep'); await boost.handleUnboost(booster);
  assert.ok(await require(P + 'database/repositories/boosterRoles').get(G, 'u1'), 'politique conserver : rôle gardé');
  await require(P + 'database/repositories/settings').set(G, 'booster_policy', 'delete'); await boost.handleUnboost(booster);
  assert.strictEqual(await require(P + 'database/repositories/boosterRoles').get(G, 'u1'), null, 'politique supprimer : rôle retiré');
  ok('rôles boosters : unique malgré la concurrence, réservé aux boosters, validations, hiérarchie, position, politique de perte de boost');

  // ===== Vocaux temporaires =====
  const vm = require(P + 'systems/temporaryVoice/manager');
  const tv = require(P + 'database/repositories/tempVoice');
  const vg = makeGuild(); let vcreated = 0; const vdeleted = [];
  const creation = chanBase(vg, C.CHANNELS.VOICE_CREATE, { parent: null, parentId: null });
  vg.channels.cache.set(creation.id, creation);
  vg.channels.create = async ({ name }) => { await sleep(20); vcreated += 1; const ch = chanBase(vg, `vc${vcreated}`, { name, send: async () => ({ id: 'panelmsg' }), delete: async () => { vdeleted.push(ch.id); vg.channels.cache.delete(ch.id); } }); vg.channels.cache.set(ch.id, ch); return ch; };
  const vmember = { id: 'vu1', displayName: 'Nox', user: { tag: 'nox#1', bot: false }, voice: { channelId: creation.id, setChannel: async function (ch) { this.channelId = ch.id; ch.members.set(vmember.id, vmember); }, disconnect: async () => {} } };
  const st = (channelId) => ({ guild: vg, channelId, member: vmember, channel: creation });
  const ev = () => vm.handleVoiceStateUpdate({}, { guild: vg, channelId: null, member: vmember }, st(creation.id));
  await Promise.all([ev(), ev(), ev()]);
  assert.strictEqual(vcreated, 1, 'un seul salon malgré les événements simultanés');
  assert.strictEqual((await tv.get('vc1')).owner_id, 'vu1');
  assert.strictEqual(vg.channels.cache.get('vc1').name, 'Voc de Nox');
  const panel = require(P + 'systems/temporaryVoice/panel'); const pj = panel.payload('vu1').components.map((c) => c.toJSON());
  assert.deepStrictEqual(pj.map((r) => r.components.length), [5, 1, 1, 1, 1]);
  vmember.voice.channelId = creation.id; vg.channels.cache.get('vc1').members.clear();
  await vm.handleVoiceStateUpdate({}, { guild: vg, channelId: 'vc1', member: vmember }, { guild: vg, channelId: null, member: vmember });
  assert.deepStrictEqual(vdeleted, ['vc1']); assert.strictEqual(await tv.get('vc1'), null);
  // blacklist : déconnecté, aucun salon créé
  await require(P + 'database/repositories/blacklist').add({ guildId: G, userId: 'vu1', authorId: 'a' });
  let disc = 0; vmember.voice.channelId = creation.id; vmember.voice.disconnect = async () => { disc += 1; };
  await ev(); assert.strictEqual(vcreated, 1); assert.strictEqual(disc, 1);
  ok('vocaux temporaires : création unique, nom, panneau 5 rangées valide, suppression si vide, blacklist refusée');

  // ===== Tickets =====
  const tr = require(P + 'database/repositories/tickets'); const ta = require(P + 'systems/tickets/actions'); const tRender = require(P + 'systems/tickets/render');
  const panelRow = await tr.createPanel({ guildId: G, channelId: 'x', title: 'Support', color: 0xffffff });
  const cat = await tr.createCategory(panelRow.id, { name: 'Aide', buttonLabel: "Besoin d'aide", buttonStyle: 'secondary', nameTemplate: 'ticket-{user}-{id}' });
  await tr.addStaffRole(cat.id, 'staffrole'); assert.strictEqual(await tr.addStaffRole(cat.id, 'staffrole'), null);
  const pp = tRender.panelPayload(await tr.getPanel(panelRow.id), await tr.listCategories(panelRow.id));
  pp.components.map((c) => c.toJSON()); pp.embeds[0].toJSON();
  assert.strictEqual(pp.embeds[0].toJSON().color, 0xffffff);
  const tg = makeGuild(); tg.roles.cache.set('staffrole', { id: 'staffrole' }); let tcount = 0; const chs = [];
  tg.channels.create = async (opt) => { await sleep(20); tcount += 1; const ch = chanBase(tg, `tk${tcount}`, { name: opt.name, topic: opt.topic, sent: [], send: async (p) => { ch.sent.push(p); }, delete: async () => tg.channels.cache.delete(ch.id), messages: { fetch: async () => new Collection() },
    permissionOverwrites: { edit: async () => {}, cache: new Collection() }, opt }); tg.channels.cache.set(ch.id, ch); chs.push(ch); return ch; };
  const tuser = { id: 'tu1', username: 'Nox Fort', tag: 'nox#1' };
  const mkOpen = () => { const r = []; return { r, guild: tg, guildId: G, user: tuser, deferReply: async () => {}, editReply: async (p) => r.push(p) }; };
  const o = await Promise.allSettled([ta.open(mkOpen(), cat.id), ta.open(mkOpen(), cat.id), ta.open(mkOpen(), cat.id)]);
  assert.strictEqual(o.filter((x) => x.status === 'fulfilled').length, 1, 'un seul ticket ouvert par catégorie'); assert.strictEqual(tcount, 1);
  assert.strictEqual(chs[0].name, `ticket-nox-fort-${(await tr.getByChannel('tk1')).id}`);
  const ovr = chs[0].opt.permissionOverwrites;
  const everyone = ovr.find((x) => x.id === G); assert.ok(everyone.deny & PermissionsBitField.Flags.ViewChannel);
  assert.ok(ovr.find((x) => x.id === 'tu1') && ovr.find((x) => x.id === 'staffrole') && ovr.find((x) => x.id === 'BOT'));
  assert.ok(chs[0].sent[0].content.includes('<@tu1>') && chs[0].sent[0].content.includes('<@&staffrole>'));
  chs[0].sent[0].components.map((c) => c.toJSON());
  const tIn = (extra = {}) => { const r = []; return { r, guild: tg, guildId: G, channelId: 'tk1', channel: chs[0], client: {}, user: { id: 'tu1', tag: 'nox#1' }, memberPermissions: new PermissionsBitField(), member: { roles: { cache: new Collection() } },
    reply: async (p) => r.push(p), update: async (p) => r.push(p), followUp: async (p) => r.push(p), ...extra }; };
  await assert.rejects(ta.claim(tIn()), /réservée au staff/);
  const staffIn = () => tIn({ user: { id: 'st1', tag: 's#1' }, member: { roles: { cache: new Collection([['staffrole', {}]]) } } });
  await ta.claim(staffIn()); await assert.rejects(ta.claim(staffIn()), /déjà pris en charge/);
  await ta.unclaim(staffIn());
  await ta.close(tIn()); await assert.rejects(ta.close(tIn()), /déjà fermé/);
  await assert.rejects(ta.reopen(tIn()), /réservée au staff/);
  await ta.reopen(staffIn()); assert.strictEqual((await tr.getByChannel('tk1')).status, 'open');
  await tr.updateCategory(cat.id, { member_can_close: false });
  await assert.rejects(ta.close(tIn()), /ne pouvez pas fermer/);
  const blk = []; await require(P + 'database/repositories/blacklist').add({ guildId: G, userId: 'tu2', authorId: 'a' });
  await assert.rejects(ta.open({ ...mkOpen(), user: { id: 'tu2', username: 'x', tag: 'x' } }, cat.id), /restreint/);
  const del = tIn({ user: { id: 'st1', tag: 's#1' }, member: staffIn().member, client: { channels: { fetch: async () => null } } });
  await ta.confirmDelete(del); assert.strictEqual(await tr.getByChannel('tk1'), null); assert.ok(!tg.channels.cache.has('tk1'));
  assert.strictEqual((await db.query('SELECT COUNT(*)::int n FROM ticket_transcripts')).rows[0].n, 1);
  const ticketsAfter = await ta.open(mkOpen(), cat.id).then(() => true); assert.ok(ticketsAfter, 'un nouveau ticket peut être ouvert après suppression');
  const tx = require(P + 'systems/tickets/transcript');
  const fakeMsgs = [{ createdAt: new Date(), author: { tag: 'a#1' }, cleanContent: '<script>alert(1)</script> bonjour', embeds: [{ title: 'T', description: 'D' }], attachments: new Collection([['1', { name: 'f.png', url: 'https://x/f.png' }]]) }];
  const html = tx.renderHtml({ id: 7, owner_id: 'o' }, 'ticket-x', fakeMsgs); assert.ok(html.includes('&lt;script&gt;') && !html.includes('<script>'));
  assert.ok(tx.renderTxt({ id: 7, owner_id: 'o' }, 'ticket-x', fakeMsgs).includes('[Fichier] f.png'));
  ok('tickets : 1 seul ouvert/catégorie malgré 3 clics, permissions, accueil, claim, close/reopen, droits membre/staff, blacklist, suppression + transcription, HTML échappé');

  // ===== Ship / durée / embeds =====
  const { compatibility } = require(P + 'commands/fun/ship');
  assert.strictEqual(compatibility('1', '2'), compatibility('2', '1')); assert.ok(compatibility('1', '2') >= 0 && compatibility('1', '2') <= 100);
  ok('ship : résultat stable quel que soit l\'ordre');

  console.log(`\nTOUS LES TESTS PASSENT (${passed} groupes)`);
  await db.pool.end();
})().catch(async (e) => { console.error('ÉCHEC', e); process.exit(1); });
