require('./setup');
const assert = require('node:assert');
const path = require('node:path').join(__dirname, '..', 'src') + '/';
const db = require(path + 'database/connection');
const scheduler = require(path + 'scheduler');
const router = require(path + 'components/router');
const { withLock } = require(path + 'utils/locks');
const { parseDuration, formatDuration } = require(path + 'utils/duration');
const settings = require(path + 'database/repositories/settings');
const pm = require(path + 'database/repositories/persistentMessages');
const bl = require(path + 'database/repositories/blacklist');
const { UserError } = require(path + 'utils/errors');
const interactionCreate = require(path + 'events/interactionCreate');
const loader = require(path + 'handlers/loader');
const { embed } = require(path + 'utils/embeds');
const { button, row } = require(path + 'utils/buttons');
const { PermissionFlagsBits, MessageFlags, Collection } = require('discord.js');

const G = process.env.GUILD_ID;
(async () => {
  await db.query('TRUNCATE blacklist, guild_settings, persistent_messages, scheduled_tasks CASCADE');
  // Durées
  assert.strictEqual(parseDuration('2h30m'), 9_000_000);
  assert.strictEqual(parseDuration('abc'), null);
  assert.strictEqual(formatDuration(93_784_000), '1 j 2 h 3 min 4 s');

  // Charte
  const e = embed({ title: 'T', description: 'D' }).toJSON();
  assert.strictEqual(e.color, 0xffffff); assert.strictEqual(e.footer.text, '/kabylie');
  assert.strictEqual(button({ id: 'a:b', label: 'x' }).toJSON().style, 2);
  assert.throws(() => button({ id: 'a', label: 'x', style: 'rose' }));

  // Verrou en mémoire : exécution en série pour une même clé
  const order = [];
  await Promise.all([1, 2, 3].map((n) => withLock('k', async () => { order.push(`s${n}`); await new Promise(r => setTimeout(r, 20)); order.push(`e${n}`); })));
  assert.deepStrictEqual(order, ['s1','e1','s2','e2','s3','e3']);

  // Dépôts
  await settings.set(G, 'x', { a: [1, 2] }); assert.deepStrictEqual(await settings.get(G, 'x'), { a: [1, 2] });
  await settings.set(G, 'arr', [1,2]);       assert.deepStrictEqual(await settings.get(G, 'arr'), [1, 2]);
  await pm.set(G, 'stats', 'c1', 'm1'); await pm.set(G, 'stats', 'c1', 'm2');
  assert.deepStrictEqual(await pm.get(G, 'stats'), { channelId: 'c1', messageId: 'm2' });
  assert.ok(await bl.add({ guildId: G, userId: 'u1', reason: 'r', authorId: 'a' }));
  assert.strictEqual(await bl.add({ guildId: G, userId: 'u1', authorId: 'a' }), null);
  assert.ok(await bl.isBlacklisted(G, 'u1')); assert.strictEqual(await bl.count(G), 1);
  assert.ok(await bl.remove(G, 'u1')); assert.ok(!(await bl.isBlacklisted(G, 'u1')));

  // Planificateur : verrou inter-instances + échéance persistante
  let runs = 0;
  scheduler.register({ name: 't-persist', intervalMs: 3_600_000, persistent: true, run: async () => { runs++; await new Promise(r => setTimeout(r, 200)); } });
  scheduler.register({ name: 't-fail', intervalMs: 1000, persistent: true, run: async () => { throw new Error('boom'); } });
  const [a, b] = await Promise.all([scheduler.runDue({}), scheduler.runDue({})]);
  assert.strictEqual(runs, 1, 'la tâche ne doit s\'exécuter qu\'une fois malgré deux déclencheurs simultanés');
  console.log('  simultané  :', a['t-persist'], '/', b['t-persist']);
  const again = await scheduler.runDue({});
  assert.strictEqual(again['t-persist'], 'not_due'); assert.strictEqual(runs, 1);
  assert.strictEqual(again['t-fail'], 'failed');
  const { rows } = await db.query("SELECT 1 FROM scheduled_tasks WHERE name='t-fail'"); assert.strictEqual(rows.length, 0, 'échec = échéance non avancée');
  // Verrou consultatif entre sessions
  const held = await db.withAdvisoryLock('zz', async () => (await db.withAdvisoryLock('zz', async () => 1)).acquired);
  assert.strictEqual(held.value, false);

  // Routeur
  let got;
  router.register('demo', { button: async (i, parts) => { got = parts; }, blacklistable: true });
  const btn = (customId) => ({ customId, guildId: G, user: { id: 'u9' }, isButton: () => true, isAnySelectMenu: () => false, isModalSubmit: () => false });
  await router.dispatch(btn('demo:go:42'), {}); assert.deepStrictEqual(got, ['go', '42']);
  await assert.rejects(router.dispatch(btn('inconnu:x'), {}), UserError);
  await bl.add({ guildId: G, userId: 'u9', authorId: 'a' });
  await assert.rejects(router.dispatch(btn('demo:go:1'), {}), /restreint/);
  await bl.remove(G, 'u9');

  // Interaction complète : /ping refusé à un non-admin, puis accepté pour un admin
  const client = { commands: new Collection(), ws: { ping: 42 } };
  loader.loadCommands(client);
  assert.ok(client.commands.has('ping'));
  const replies = [];
  const mk = (admin) => ({
    guildId: G, commandName: 'ping', user: { id: 'u1' }, replied: false, deferred: false,
    memberPermissions: { has: (p) => admin && p === PermissionFlagsBits.Administrator },
    member: { roles: { cache: new Collection() } },
    isAutocomplete: () => false, isChatInputCommand: () => true, isMessageComponent: () => false, isModalSubmit: () => false,
    reply(p) { replies.push(['reply', p]); this.replied = true; },
    deferReply(p) { replies.push(['defer', p]); this.deferred = true; },
    editReply(p) { replies.push(['edit', p]); },
    followUp(p) { replies.push(['follow', p]); },
  });
  await interactionCreate.execute(client, mk(false));
  assert.strictEqual(replies[0][0], 'reply'); assert.strictEqual(replies[0][1].flags, MessageFlags.Ephemeral);
  assert.match(replies[0][1].embeds[0].toJSON().description, /permission/);
  replies.length = 0;
  await interactionCreate.execute(client, mk(true));
  assert.deepStrictEqual(replies.map(r => r[0]), ['defer', 'edit']);
  const fields = replies[1][1].embeds[0].toJSON().fields.map(f => f.name);
  assert.deepStrictEqual(fields, ['Gateway', 'Base de données', 'Disponibilité']);
  // Mauvais serveur
  replies.length = 0; const other = mk(true); other.guildId = '999999999999999999';
  await interactionCreate.execute(client, other); assert.match(replies[0][1].embeds[0].toJSON().description, /réservé/);

  console.log('TOUS LES TESTS COMPORTEMENTAUX PASSENT');
  await db.pool.end();
})().catch(e => { console.error('ÉCHEC', e); process.exit(1); });
