const express = require('express');
const authenticateClan = require('./middleware/authenticateClan');
const createHealthRouter = require('./routes/health');
const createClanRouter = require('./routes/clan');
const createPointsRouter = require('./routes/points');
const createBlacklistRouter = require('./routes/blacklist');
const createRanksRouter = require('./routes/ranks');
const createMedalsRouter = require('./routes/medals');
const createPendingRouter = require('./routes/pending');

function createServer({ client }) {
  const app = express();

  app.use(express.json());

  app.use('/status', createHealthRouter({ client }));
  app.use('/v1/clan', authenticateClan, createClanRouter());
  app.use('/v1/points', authenticateClan, createPointsRouter({ client }));
  app.use('/v1/blacklist', authenticateClan, createBlacklistRouter());
  app.use('/v1/ranks', authenticateClan, createRanksRouter({ client }));
  app.use('/v1/medals', authenticateClan, createMedalsRouter({ client }));
  app.use('/v1/pending', authenticateClan, createPendingRouter());

  app.use((req, res) => {
    res.status(404).json({ error: 'Not found.' });
  });

  // Express recognizes error handlers by their four arguments, so "next" must stay in the signature.
  app.use((error, req, res, next) => {
    if (error.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Invalid JSON body.' });
    }

    console.error('[web] Unhandled error:', error);
    return res.status(500).json({ error: 'Internal server error.' });
  });

  return app;
}

module.exports = { createServer };
