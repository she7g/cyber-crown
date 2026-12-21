const { Router } = require('express');
const moderation = require('../../services/moderation');
const joinRequests = require('../../services/joinRequests');
const requireScope = require('../middleware/requireScope');

function toUserId(value) {
  const id = Number(value);

  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function fail(error, res, next) {
  if (error instanceof moderation.ModerationError) return res.status(400).json({ error: error.message });

  return next(error);
}

// The people who asked to join the Roblox group of the clan. All of it needs the "pending.manage" access grant, and the
// clan's Roblox key must be able to read and accept group join requests.
//   GET  /v1/pending                one page of requests. Send ?pageToken=... (the nextPageToken of the last page) for the next one.
//   POST /v1/pending/accept         { "robloxUserId": 123 }   (a blacklisted account is refused)
//   POST /v1/pending/decline        { "robloxUserId": 123 }
module.exports = function createPendingRouter() {
  const router = Router();

  router.get('/', requireScope('pending.manage'), async (req, res, next) => {
    const pageToken = typeof req.query.pageToken === 'string' && req.query.pageToken.length <= 500 ? req.query.pageToken : undefined;

    try {
      return res.json(await joinRequests.listPending({ clan: req.clan, pageToken }));
    } catch (error) {
      return fail(error, res, next);
    }
  });

  for (const action of ['accept', 'decline']) {
    router.post(`/${action}`, requireScope('pending.manage'), async (req, res, next) => {
      const robloxUserId = toUserId(req.body?.robloxUserId);

      if (!robloxUserId) return res.status(400).json({ error: 'robloxUserId must be a positive integer.' });

      try {
        await joinRequests[action]({ clan: req.clan, robloxUserId });

        return res.json({ robloxUserId, result: action === 'accept' ? 'accepted' : 'declined' });
      } catch (error) {
        return fail(error, res, next);
      }
    });
  }

  return router;
};
