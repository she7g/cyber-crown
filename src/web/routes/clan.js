const { Router } = require('express');

// Routes in this file are protected by the authenticateClan middleware, so req.clan is always set.
module.exports = function createClanRouter() {
  const router = Router();

  // Lets a game (or curl) check that its API key works and see which clan it belongs to.
  router.get('/', (req, res) => {
    res.json({ clan: req.clan });
  });

  return router;
};
