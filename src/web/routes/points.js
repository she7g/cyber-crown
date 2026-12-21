const { Router } = require('express');
const points = require('../../services/points');
const pointsRepo = require('../../database/repositories/points');
const requireScope = require('../middleware/requireScope');
const { postReviewRequest } = require('../../bot/pointsReview');
const { runAutoPromotion } = require('../../bot/autoPromotion');

// The game sends points here. They stay pending until a reviewer releases them in Discord.
module.exports = function createPointsRouter({ client }) {
  const router = Router();

  router.post('/', requireScope('points.submit'), async (req, res, next) => {
    try {
      const { batch, created } = await points.submitBatch(req.clan, req.body);

      // The game never waits for Discord: the review message is posted in the background.
      if (created) void postReviewRequest(client, req.clan, batch);

      return res.status(created ? 202 : 200).json({
        batchId: batch.id,
        status: batch.status,
        entries: batch.entries.length,
        duplicate: !created,
      });
    } catch (error) {
      if (error instanceof points.PointsError) {
        return res.status(error.status).json({ error: error.message });
      }
      return next(error);
    }
  });

  // A player's points in the clan: the approved ones, and the pending ones that wait for a reviewer.
  router.get('/:userId', requireScope('points.read'), async (req, res, next) => {
    const userId = Number(req.params.userId);

    if (!Number.isSafeInteger(userId) || userId <= 0) return res.status(400).json({ error: 'Invalid user ID.' });

    try {
      const balance = await pointsRepo.getBalance(req.clan.id, userId);

      return res.json({ userId, approved: balance.approved, pending: balance.pending, pendingEntries: balance.pendingEntries });
    } catch (error) {
      return next(error);
    }
  });

  // Sets the XP (the approved points) of a player to an exact value. Body: { "robloxUserId": 123, "xp": 150, "reason": "..." }
  // The reason is optional. More XP can reach the next rank, so the automatic promotion that follows released points runs too.
  router.post('/set', requireScope('xp.set'), async (req, res, next) => {
    try {
      const robloxUserId = req.body?.robloxUserId;

      const result = await points.setBalance({
        clan: req.clan,
        robloxUserId,
        xp: req.body?.xp,
        reason: req.body?.reason ?? undefined,
      });

      if (result.current > result.previous) void runAutoPromotion(client, req.clan, { entries: [{ robloxUserId }] });

      return res.json({ robloxUserId, previous: result.previous, xp: result.current, changed: result.changed });
    } catch (error) {
      if (error instanceof points.PointsError) {
        return res.status(error.status).json({ error: error.message });
      }
      return next(error);
    }
  });

  return router;
};
