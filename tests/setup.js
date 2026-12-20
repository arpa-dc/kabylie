'use strict';

// Variables factices + base de test dédiée. Ces tests VIDENT des tables : ils refusent de tourner
// sur une base dont le nom ne contient pas « test », pour ne jamais toucher aux données réelles.
const url = process.env.TEST_DATABASE_URL;
if (!url) {
  console.error('Définissez TEST_DATABASE_URL (ex. postgres://user:pass@localhost:5432/kabylie_test).');
  process.exit(1);
}
const dbName = new URL(url).pathname.replace('/', '');
if (!/test/i.test(dbName)) {
  console.error(`Base « ${dbName} » refusée : le nom doit contenir « test » (les tests suppriment des données).`);
  process.exit(1);
}

process.env.DATABASE_URL = url;
process.env.DISCORD_TOKEN = 'faux-token';
process.env.CLIENT_ID = '123456789012345678';
process.env.GUILD_ID = '223456789012345678';
process.env.CRON_SECRET = '0123456789abcdef0123';
process.env.PORT = '3999';
process.env.LOG_LEVEL = 'error';
