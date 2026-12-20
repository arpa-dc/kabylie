'use strict';

const { spawnSync } = require('node:child_process');
const path = require('node:path');

const files = ['core', 'features', 'commands', 'voice', 'invites'].map((name) => path.join(__dirname, `${name}.test.js`));

// Applique les migrations sur la base de test, puis lance chaque suite.
const steps = [[path.join(__dirname, 'migrate.js')], ...files.map((file) => [file])];
for (const [file] of steps) {
  console.log(`\n> ${path.basename(file)}`);
  const result = spawnSync(process.execPath, [file], { stdio: 'inherit', env: process.env });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
console.log('\nToutes les suites de tests passent.');
