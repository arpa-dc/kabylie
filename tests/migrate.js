'use strict';

require('./setup');
const { migrate } = require('../src/database/migrate');
const { pool } = require('../src/database/connection');

migrate()
  .then(() => pool.end())
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
