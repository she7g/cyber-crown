const { Router } = require('express');
const moderation = require('../../services/moderation');
const medals = require('../../services/medals');
const { announceMedal } = require('../../bot/medalAnnouncements');
const { giveMedalRoles, takeMedalRoles } = require('../../bot/medalRoles');
const requireScope = require('../middleware/requireScope');

// What the API key is when it acts. The medal ledger and the announcement show it as coming from the API.
const API_EXECUTOR = { discordId: 'api' };

function toUserId(value) {
  const id = Number(value);

  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

// Games know medals by name, so a "medal" name works as well as a "medalId".
async function pickMedalId(clan, body) {
  if (typeof body.medalId === 'string') return body.medalId;

  if (typeof body.medal === 'string') {
    const wanted = body.medal.trim().toLowerCase();
    const found = (await medals.listMedals(clan)).find((medal) => medal.name.toLowerCase() === wanted);

    if (!found) throw new medals.MedalError(`The clan has no medal named "${body.medal.trim()}".`);

    return found.id;
  }

  throw new medals.MedalError('Give a "medal" (its name) or a "medalId".');
}

function fail(error, res, next) {
  if (error instanceof medals.MedalError || error instanceof moderation.ModerationError) {
    return res.status(400).json({ error: error.message });
  }

  return next(error);
}

// The roles of a medal that were given or taken, for the answer of the API. "reason" says why none were, when it is the case.
function describeRoles(result) {
  return { changed: result.changed, skipped: result.skipped, reason: result.reason };
}

//   GET  /v1/medals          the medals of the clan, with the roles each gives     (needs "medal.award" or "medal.unaward")
//   POST /v1/medals/award    { "robloxUserId": 123, "medal": "Veteran", "reason": "..." }     (needs "medal.award")
//   POST /v1/medals/unaward  { "robloxUserId": 123, "medal": "Veteran" }                      (needs "medal.unaward")
// "medalId" can be used instead of "medal", and "reason" is optional. Awarding gives the roles of the medal to the
// Discord account the player linked, when it is in the server, and taking the medal back removes them. The answer says
// which roles changed under "roles".
module.exports = function createMedalsRouter({ client }) {
  const router = Router();

  router.get('/', requireScope(['medal.award', 'medal.unaward']), async (req, res, next) => {
    try {
      const all = await medals.listMedals(req.clan);

      return res.json({
        medals: all.map((medal) => ({ id: medal.id, name: medal.name, emoji: medal.emoji, description: medal.description, roleIds: medal.roleIds })),
      });
    } catch (error) {
      return next(error);
    }
  });

  router.post('/award', requireScope('medal.award'), async (req, res, next) => {
    const robloxUserId = toUserId(req.body?.robloxUserId);

    if (!robloxUserId) return res.status(400).json({ error: 'robloxUserId must be a positive integer.' });

    try {
      const { medal, target, reason } = await medals.awardMedal({
        clan: req.clan,
        executor: API_EXECUTOR,
        medalId: await pickMedalId(req.clan, req.body),
        robloxUserId,
        reason: typeof req.body.reason === 'string' ? req.body.reason : null,
      });

      const roles = await giveMedalRoles(client, req.clan, { robloxUserId: Number(target.id), medal });

      void announceMedal(client, req.clan, { medal, username: target.name, robloxUserId: target.id, awardedBy: null, reason });

      return res.json({ robloxUserId: target.id, username: target.name, medal: { id: medal.id, name: medal.name }, roles: describeRoles(roles) });
    } catch (error) {
      return fail(error, res, next);
    }
  });

  router.post('/unaward', requireScope('medal.unaward'), async (req, res, next) => {
    const robloxUserId = toUserId(req.body?.robloxUserId);

    if (!robloxUserId) return res.status(400).json({ error: 'robloxUserId must be a positive integer.' });

    try {
      const { medal, target } = await medals.unawardMedal({
        clan: req.clan,
        executor: API_EXECUTOR,
        medalId: await pickMedalId(req.clan, req.body),
        robloxUserId,
      });

      const roles = await takeMedalRoles(client, req.clan, { robloxUserId: Number(target.id), medal });

      return res.json({ robloxUserId: target.id, username: target.name, medal: { id: medal.id, name: medal.name }, roles: describeRoles(roles) });
    } catch (error) {
      return fail(error, res, next);
    }
  });

  return router;
};
