const { Pool } = require('pg');
const config = require('../config');

const pool = new Pool({ connectionString: config.database.url });

pool.on('error', (error) => {
  console.error('[database] Unexpected error on an idle client:', error);
});

module.exports = pool;
