const { Router } = require('express');
const blacklistRepo = require('../../database/repositories/blacklist');
const requireScope = require('../middleware/requireScope');

// Lets the game ask whether a player is blacklisted in the clan. The clan comes from the API key.
module.exports = function createBlacklistRouter() {
  const router = Router();

  // Every blacklisted user ID of the clan, for games that prefer to keep a copy.
  router.get('/', requireScope('blacklist.read'), async (req, res, next) => {
    try {
      const ids = await blacklistRepo.listIds(req.clan.id);

      return res.json({ userIds: [...ids].map(Number) });
    } catch (error) {
      return next(error);
    }
  });

  // One player. "displayReason" is what the game can show when it kicks them.
  router.get('/:userId', requireScope('blacklist.read'), async (req, res, next) => {
    const userId = Number(req.params.userId);

    if (!Number.isSafeInteger(userId) || userId <= 0) return res.status(400).json({ error: 'Invalid user ID.' });

    try {
      const entry = await blacklistRepo.get(req.clan.id, userId);

      return res.json(entry ? { blacklisted: true, displayReason: entry.displayReason } : { blacklisted: false });
    } catch (error) {
      return next(error);
    }
  });

  return router;
};
