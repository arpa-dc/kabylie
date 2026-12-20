require('./setup');
const assert = require('node:assert');
const P = require('node:path').join(__dirname, '..', 'src') + '/';
const { Collection } = require('discord.js');
const db = require(P + 'database/connection');
const env = require(P + 'config/env');
const tracker = require(P + 'systems/invites');
const repo = require(P + 'database/repositories/invites');
const statistics = require(P + 'systems/statistics');
const G = env.GUILD_ID;

(async () => {
  await db.query('TRUNCATE invite_codes, invite_joins, guild_settings CASCADE');

  // ----- Panneau de statistiques : copie de la capture de référence
  const payload = statistics.buildPayload({ guild: { iconURL: () => 'https://cdn.example/icon.png' }, total: 2709, online: 587, inVoice: 27, streaming: 1, boosts: 80 });
  const e = payload.embeds[0].toJSON();
  assert.strictEqual(e.title, '/kabylie Statistiques');
  assert.strictEqual(e.description, '*Membres :* **2709**\n*En ligne :* **587**\n*En vocal :* **27**\n*En stream :* **1**\n*Boosts :* **80**');
  assert.strictEqual(e.color, 0xffffff); assert.strictEqual(e.footer, undefined); assert.strictEqual(e.timestamp, undefined);
  assert.strictEqual(e.thumbnail.url, 'https://cdn.example/icon.png');
  assert.ok(statistics.buildPayload({ guild: { iconURL: () => null }, total: 1, online: null, inVoice: 0, streaming: 0, boosts: 0 }).embeds[0].toJSON().description.includes('*En ligne :* **—**'));
  console.log('  ok  stats : titre, 5 lignes italique/gras, miniature, sans footer ni heure');

  // ----- Suivi des invitations avec un faux serveur
  const A = 'inviterA', B = 'inviterB', C = 'inviterC';
  const state = new Map(); // code -> { uses, maxUses, inviter }
  state.set('a1', { uses: 3, maxUses: 0, inviter: A }); state.set('b1', { uses: 1, maxUses: 0, inviter: B }); state.set('c1', { uses: 0, maxUses: 1, inviter: C });
  let denied = false;
  const guild = { id: G, memberCount: 100, members: { cache: new Collection(), fetch: async () => {} } };
  guild.invites = { fetch: async () => { if (denied) throw new Error('Missing Permissions'); return new Collection([...state].map(([code, v]) => [code, { code, uses: v.uses, maxUses: v.maxUses, inviter: { id: v.inviter } }])); } };
  const client = { guilds: { cache: new Collection([[G, guild]]) } };
  const member = (id) => { const m = { id, guild, user: { bot: false } }; guild.members.cache.set(id, m); return m; };
  const join = (id, code) => { state.get(code).uses += 1; return tracker.handleJoin(member(id)); };

  tracker.reset(); await tracker.onReady(client);
  assert.ok(tracker.isAvailable());
  assert.deepStrictEqual(await tracker.statsFor(guild, A), { total: 3, stillHere: 0 }, 'le total reprend les utilisations existantes');

  await join('m1', 'a1');
  assert.deepStrictEqual(await tracker.statsFor(guild, A), { total: 4, stillHere: 1 });

  // deux arrivées avant le moindre traitement : chacune est rattachée à son invitation
  state.get('a1').uses += 1; state.get('b1').uses += 1;
  await Promise.all([tracker.handleJoin(member('m2')), tracker.handleJoin(member('m3'))]);
  assert.deepStrictEqual(await tracker.statsFor(guild, A), { total: 5, stillHere: 2 });
  assert.deepStrictEqual(await tracker.statsFor(guild, B), { total: 2, stillHere: 1 });
  const rows = (await db.query("SELECT member_id, inviter_id FROM invite_joins WHERE member_id IN ('m2','m3') ORDER BY member_id")).rows;
  assert.strictEqual(new Set(rows.map((r) => r.inviter_id)).size, 2, 'm2 et m3 attribués à deux inviteurs différents');

  // invitation à usage unique : elle disparaît à sa dernière utilisation
  state.delete('c1'); await tracker.handleJoin(member('m4'));
  assert.deepStrictEqual(await tracker.statsFor(guild, C), { total: 1, stillHere: 1 }, 'invitation supprimée après usage : attribuée à son créateur');

  // départ : plus compté dans « encore sur le serveur », mais toujours dans le total
  guild.members.cache.delete('m1'); await tracker.handleLeave({ id: 'm1', guild });
  assert.deepStrictEqual(await tracker.statsFor(guild, A), { total: 5, stillHere: 1 });
  // retour du même membre : une seule arrivée ouverte
  state.get('a1').uses += 1; await tracker.handleJoin(member('m1'));
  assert.strictEqual((await db.query("SELECT COUNT(*)::int n FROM invite_joins WHERE member_id='m1' AND left_at IS NULL")).rows[0].n, 1);
  // membre parti sans événement (bot hors ligne) : pas compté car absent du serveur
  guild.members.cache.delete('m2'); assert.strictEqual((await tracker.statsFor(guild, A)).stillHere, 1);
  // arrivée sans invitation identifiable : enregistrée sans inviteur, personne n'est crédité
  const before = (await tracker.statsFor(guild, A)).total; await tracker.handleJoin(member('m5'));
  assert.strictEqual((await tracker.statsFor(guild, A)).total, before);
  assert.strictEqual((await db.query("SELECT inviter_id FROM invite_joins WHERE member_id='m5'")).rows[0].inviter_id, null);
  // arrivées pendant une coupure : reprises au redémarrage
  state.get('b1').uses += 2; tracker.reset(); await tracker.onReady(client);
  assert.strictEqual((await tracker.statsFor(guild, B)).total, 4);
  // nouvelle invitation créée en direct
  state.set('n1', { uses: 0, maxUses: 0, inviter: B }); await tracker.handleInviteCreate({ guild: { id: G }, code: 'n1', uses: 0, maxUses: 0, inviter: { id: B } });
  await join('m6', 'n1'); assert.strictEqual((await tracker.statsFor(guild, B)).total, 5);
  // un bot qui rejoint n'est pas compté
  await tracker.handleJoin({ id: 'bot1', guild, user: { bot: true } }); assert.strictEqual((await db.query("SELECT 1 FROM invite_joins WHERE member_id='bot1'")).rowCount, 0);
  console.log('  ok  invitations : total depuis toujours, encore présents, arrivées simultanées, usage unique, départ/retour, coupure, nouvelle invitation');

  // permission manquante : suivi désactivé proprement
  denied = true; tracker.reset(); await tracker.onReady(client); assert.ok(!tracker.isAvailable());
  const cmd = require(P + 'commands/invites/invitations');
  await assert.rejects(cmd.execute({}), /Gérer le serveur/);
  denied = false; tracker.reset(); await tracker.onReady(client);

  // commande
  const out = []; const user = { id: A, username: 'Alice', displayAvatarURL: () => 'https://cdn.example/a.png' };
  guild.members.fetch = async () => {}; guild.members.cache.set(A, { id: A, displayName: 'Alice' });
  await cmd.execute({ guild, user: { id: 'viewer' }, options: { getUser: () => user }, deferReply: async () => {}, editReply: async (p) => out.push(p) });
  const emb = out[0].embeds[0].toJSON();
  assert.strictEqual(emb.title, 'Invitations de Alice'); assert.ok(/Depuis toujours :\* \*\*6\*\*/.test(emb.description) && /Encore sur le serveur :\* \*\*1\*\*/.test(emb.description));
  assert.strictEqual(emb.color, 0xffffff);
  const json = cmd.data.toJSON(); assert.strictEqual(json.name, 'invitations');
  console.log('  ok  /invitations : embed blanc avec les deux compteurs, refus clair sans permission');

  await db.pool.end(); console.log('\nTESTS INVITATIONS OK');
})().catch((err) => { console.error('ÉCHEC', err); process.exit(1); });
