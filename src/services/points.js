const pointsRepo = require('../database/repositories/points');
const accountLinks = require('../database/repositories/accountLinks');

const MAX_ENTRIES_PER_BATCH = 100;
const MAX_AMOUNT_PER_ENTRY = 1000;
const MAX_KEY_LENGTH = 100;
const MAX_JOB_ID_LENGTH = 100;
const MAX_REASON_LENGTH = 200;
const MAX_XP = 1000000;

// The message of a PointsError is safe to show to users. "status" is the HTTP status for the API.
class PointsError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'PointsError';
    this.status = status;
  }
}

function isText(value, max) {
  return typeof value === 'string' && value.length > 0 && value.length <= max;
}

// Validates the body sent by the game and returns a clean version of it.
function normalizeBatchPayload(body) {
  const { idempotencyKey, jobId, reason, entries } = body && typeof body === 'object' ? body : {};

  if (!isText(idempotencyKey, MAX_KEY_LENGTH)) {
    throw new PointsError(`"idempotencyKey" must be a non-empty string (max ${MAX_KEY_LENGTH} characters).`);
  }
  if (jobId !== undefined && !isText(jobId, MAX_JOB_ID_LENGTH)) {
    throw new PointsError(`"jobId" must be a non-empty string (max ${MAX_JOB_ID_LENGTH} characters).`);
  }
  if (reason !== undefined && !isText(reason, MAX_REASON_LENGTH)) {
    throw new PointsError(`"reason" must be a non-empty string (max ${MAX_REASON_LENGTH} characters).`);
  }
  if (!Array.isArray(entries) || entries.length === 0 || entries.length > MAX_ENTRIES_PER_BATCH) {
    throw new PointsError(`"entries" must be an array with 1 to ${MAX_ENTRIES_PER_BATCH} items.`);
  }

  const seen = new Set();

  const normalized = entries.map((entry) => {
    const userId = entry?.robloxUserId;
    const amount = entry?.amount;

    if (!Number.isSafeInteger(userId) || userId <= 0) {
      throw new PointsError('Every entry needs a positive integer "robloxUserId".');
    }
    if (!Number.isInteger(amount) || amount <= 0 || amount > MAX_AMOUNT_PER_ENTRY) {
      throw new PointsError(`Every entry needs an integer "amount" between 1 and ${MAX_AMOUNT_PER_ENTRY}.`);
    }
    if (seen.has(userId)) {
      throw new PointsError(`Duplicate robloxUserId ${userId} in the same batch.`);
    }

    seen.add(userId);
    return { robloxUserId: userId, amount };
  });

  return { idempotencyKey, jobId: jobId ?? null, reason: reason ?? null, entries: normalized };
}

// Stores a batch sent by the game. It stays pending until a reviewer decides.
function submitBatch(clan, body) {
  return pointsRepo.createBatch({ clanId: clan.id, ...normalizeBatchPayload(body) });
}

// decision is "approved" or "rejected".
async function reviewBatch({ batchId, decision, reviewerDiscordId }) {
  const batch = await pointsRepo.getBatch(batchId);

  if (!batch) throw new PointsError('This batch no longer exists.', 404);
  if (batch.status !== 'pending') throw new PointsError(`This batch was already ${batch.status}.`, 409);

  // Nobody can release points that include their own account.
  if (decision === 'approved') {
    const link = await accountLinks.getLinkByDiscordId(reviewerDiscordId);
    const includesReviewer = link && batch.entries.some((entry) => String(entry.robloxUserId) === String(link.robloxUserId));

    if (includesReviewer) {
      throw new PointsError('You cannot release a batch that includes your own account. Ask another reviewer.', 403);
    }
  }

  const reviewed = await pointsRepo.reviewBatch({ batchId, status: decision, reviewerDiscordId });

  if (!reviewed) throw new PointsError('This batch was just reviewed by someone else.', 409);

  return reviewed;
}

function totalOf(batch) {
  return batch.entries.reduce((sum, entry) => sum + entry.amount, 0);
}

// Sets the approved points (the XP) of a player to an exact value. The difference is recorded as an approved
// adjustment, which can be negative, so the ledger keeps the history. It is not reviewed afterwards: whoever sets it
// is the reviewer. "reviewer" is a Discord ID, or "api" (the default) when a game does it with the API key.
// Returns { previous, current, changed }.
async function setBalance({ clan, robloxUserId, xp, reason, reviewer = 'api' }) {
  if (!Number.isSafeInteger(robloxUserId) || robloxUserId <= 0) throw new PointsError('"robloxUserId" must be a positive integer.');
  if (!Number.isInteger(xp) || xp < 0 || xp > MAX_XP) throw new PointsError(`"xp" must be a whole number from 0 to ${MAX_XP}.`);
  if (reason !== undefined && !isText(reason, MAX_REASON_LENGTH)) {
    throw new PointsError(`"reason" must be a non-empty string (max ${MAX_REASON_LENGTH} characters).`);
  }

  return pointsRepo.setApprovedBalance({
    clanId: clan.id,
    robloxUserId,
    target: xp,
    reason: reason ?? (reviewer === 'api' ? 'XP set through the API' : 'XP set by a moderator'),
    reviewer,
  });
}

module.exports = { PointsError, normalizeBatchPayload, submitBatch, reviewBatch, setBalance, totalOf };
