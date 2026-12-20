require('./setup');
const assert = require('node:assert');
const P = require('node:path').join(__dirname, '..', 'src') + '/';
const { Collection, PermissionsBitField } = require('discord.js');
const db = require(P + 'database/connection'); const env = require(P + 'config/env'); const G = env.GUILD_ID;
const tv = require(P + 'database/repositories/tempVoice'); const voice = require(P + 'systems/temporaryVoice'); const boost = require(P + 'systems/boosterRoles');
const ALL = new PermissionsBitField(PermissionsBitField.All);
(async () => {
  await db.query('TRUNCATE temp_voice_channels, booster_roles CASCADE');
  await tv.insert({ channelId: 'vc9', guildId: G, ownerId: 'owner1' });
  const edits = [], deletes = []; let name = null, limit = null;
  const ch = { id: 'vc9', name: 'Voc de X', userLimit: 0, members: new Collection(), guild: null, permissionsFor: () => ALL,
    permissionOverwrites: { edit: async (t, f) => edits.push([t.id ?? t, f]), delete: async (t) => deletes.push(t.id ?? t) }, setName: async (n) => { name = n; }, setUserLimit: async (l) => { limit = l; } };
  const target = { id: 'tg1', user: { bot: false, id: 'tg1' }, permissions: new PermissionsBitField(), roles: { cache: new Collection() }, voice: { channelId: 'vc9', disconnect: async () => { target.out = true; } } };
  const guild = { id: G, channels: { cache: new Collection([['vc9', ch]]) }, roles: { everyone: { id: G } }, members: { me: { permissions: ALL }, fetch: async (id) => (id === 'tg1' ? target : null) } };
  ch.guild = guild;
  const out = [];
  const mk = (userId, extra = {}) => ({ guild, guildId: G, channelId: 'vc9', user: { id: userId, tag: 't' }, member: { roles: { cache: new Collection() } }, memberPermissions: new PermissionsBitField(), users: new Collection([['tg1', { id: 'tg1' }]]),
    fields: { getTextInputValue: () => 'Nouveau salon' }, showModal: async (m) => out.push(m.toJSON()), reply: async (p) => out.push(p), update: async (p) => out.push(p), followUp: async (p) => out.push(p), deferReply: async () => {}, editReply: async (p) => out.push(p), ...extra });
  const c = voice.components;
  await assert.rejects(c.button(mk('intrus'), ['rename']), /propriétaire/);
  await c.button(mk('owner1'), ['rename']); await c.button(mk('owner1'), ['limit']); assert.strictEqual(out.length, 2);
  await c.modal(mk('owner1'), ['rename']); assert.strictEqual(name, 'Nouveau salon');
  await c.modal(mk('owner1', { fields: { getTextInputValue: () => '5' } }), ['limit']); assert.strictEqual(limit, 5);
  await assert.rejects(c.modal(mk('owner1', { fields: { getTextInputValue: () => 'abc' } }), ['limit']), /entre 0 et 99/);
  await c.select(mk('owner1'), ['ban']); assert.ok(target.out, 'le membre banni est déconnecté'); assert.strictEqual(await tv.getAccess('vc9', 'tg1'), 'ban');
  assert.deepStrictEqual(edits.at(-1)[1], { Connect: false, ViewChannel: false });
  await c.select(mk('owner1'), ['unban']); assert.strictEqual(await tv.getAccess('vc9', 'tg1'), null); assert.deepStrictEqual(deletes, ['tg1']);
  await assert.rejects(c.select(mk('owner1'), ['unban']), /pas banni/);
  await c.select(mk('owner1'), ['allow']); assert.strictEqual(await tv.getAccess('vc9', 'tg1'), 'allow');
  await c.select(mk('owner1'), ['revoke']); assert.strictEqual(await tv.getAccess('vc9', 'tg1'), null);
  await assert.rejects(c.select(mk('owner1', { users: new Collection([['owner1', { id: 'owner1' }]]) }), ['ban']), /Un|Ce membre|introuvable|propriétaire/);
  await c.button(mk('owner1'), ['lock']); assert.strictEqual((await tv.get('vc9')).locked, true); await assert.rejects(c.button(mk('owner1'), ['lock']), /déjà verrouillé/);
  await c.button(mk('owner1'), ['unlock']); assert.strictEqual((await tv.get('vc9')).locked, false);
  await c.button(mk('owner1'), ['info']);
  await c.button(mk('x', { memberPermissions: new PermissionsBitField(PermissionsBitField.Flags.Administrator) }), ['info']); // admin = accès
  await require(P + 'database/repositories/settings').set(G, 'voice_staff_roles', ['staffv']);
  await c.button(mk('x', { member: { roles: { cache: new Collection([['staffv', {}]]) } } }), ['info']);
  // formulaire des boosters (limites Discord)
  const bg = { id: G, roles: { cache: new Collection() }, members: { fetch: async () => ({ id: 'bu', premiumSince: new Date() }) } };
  const bo = []; await boost.components.button({ guild: bg, guildId: G, user: { id: 'bu' }, showModal: async (m) => bo.push(m.toJSON()) }, ['create']);
  assert.strictEqual(bo[0].components.length, 2);
  console.log('  ok  vocaux (formulaires, ban/unban/allow/revoke, verrou, droits propriétaire/staff/admin) + formulaire booster valides');
  await db.pool.end();
})().catch((e) => { console.error('ÉCHEC', e); process.exit(1); });
