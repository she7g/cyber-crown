const { Router } = require('express');
const pool = require('../../database/pool');

module.exports = function createHealthRouter({ client }) {
  const router = Router();

  router.get('/', async (req, res) => {
    let database = 'ok';

    try {
      await pool.query('SELECT 1');
    } catch {
      database = 'down';
    }

    res.json({
      status: 'ok',
      bot: client.isReady() ? 'ready' : 'starting',
      database,
    });
  });

  return router;
};
