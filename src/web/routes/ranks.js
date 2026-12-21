const { Router } = require('express');
const moderation = require('../../services/moderation');
const rankChanges = require('../../services/rankChanges');
const roleSync = require('../../services/roleSync');
const { rankLabel } = require('../../services/experience');
const ranksRepo = require('../../database/repositories/ranks');
const { announceRankChange } = require('../../bot/rankAnnouncements');
const requireScope = require('../middleware/requireScope');

// What the API key is when it acts: the clan itself, so the rank hierarchy of a moderator does not hold it back.
const API_EXECUTOR = { discordId: 'api', isOwner: true };

function toUserId(value) {
  const id = Number(value);

  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function describeRank(rank) {
  return { name: rank.name, robloxRank: rank.robloxRank };
}

// Needs the "rank.edit" access grant, and the clan's Roblox key must be able to change ranks in the group.
//   POST /v1/ranks/promote and POST /v1/ranks/demote
//   Body: { "robloxUserId": 123, "robloxRank": 5, "reason": "..." }  (robloxRank and reason are optional)
// Without robloxRank the player moves one rank along the clan's ranks. With it, to the rank linked to that Roblox rank.
module.exports = function createRanksRouter({ client }) {
  const router = Router();

  for (const direction of ['promote', 'demote']) {
    router.post(`/${direction}`, requireScope('rank.edit'), async (req, res, next) => {
      const robloxUserId = toUserId(req.body?.robloxUserId);

      if (!robloxUserId) return res.status(400).json({ error: 'robloxUserId must be a positive integer.' });

      const wantedRank = req.body.robloxRank;

      if (wantedRank !== undefined && !(Number.isInteger(wantedRank) && wantedRank >= 0 && wantedRank <= 255)) {
        return res.status(400).json({ error: 'robloxRank must be a whole number from 0 to 255.' });
      }

      try {
        let rankId;

        if (wantedRank !== undefined) {
          const wanted = (await ranksRepo.listRanks(req.clan.id)).find((rank) => rank.robloxRank === wantedRank);

          if (!wanted) return res.status(400).json({ error: `The clan has no rank linked to Roblox rank ${wantedRank}.` });

          rankId = wanted.id;
        }

        const reason = typeof req.body.reason === 'string' ? req.body.reason.trim().slice(0, 300) || undefined : undefined;

        const outcome = await rankChanges.changeRank({ clan: req.clan, executor: API_EXECUTOR, robloxUserId, direction, rankId, reason });

        // The rank already changed in Roblox. Updating Discord is a bonus, and the game never waits for it.
        const guild = req.clan.discordGuildId ? client.guilds.cache.get(req.clan.discordGuildId) : null;

        if (guild) {
          roleSync
            .applyRank({
              guild,
              clan: req.clan,
              robloxUserId: outcome.target.id,
              rank: { rank: outcome.to.robloxRank, name: outcome.to.name },
            })
            .catch((error) => console.error('[api] Could not update the Discord roles:', error.message));
        }

        void announceRankChange(client, req.clan, {
          kind: direction,
          username: outcome.target.name,
          robloxUserId: outcome.target.id,
          from: rankLabel(outcome.from),
          to: rankLabel(outcome.to),
          moderatorDiscordId: null,
        });

        return res.json({
          robloxUserId: outcome.target.id,
          username: outcome.target.name,
          from: describeRank(outcome.from),
          to: describeRank(outcome.to),
        });
      } catch (error) {
        if (error instanceof moderation.ModerationError) return res.status(400).json({ error: error.message });
        return next(error);
      }
    });
  }

  return router;
};
