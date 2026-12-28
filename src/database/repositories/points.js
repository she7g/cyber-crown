const crypto = require('node:crypto');
const pool = require('../pool');

// Note: node-postgres returns BIGINT columns (like roblox_user_id) as strings.
function toBatch(row, entries) {
  return {
    id: row.id,
    clanId: row.clan_id,
    idempotencyKey: row.idempotency_key,
    jobId: row.job_id,
    reason: row.reason,
    status: row.status,
    submittedAt: row.submitted_at,
    reviewedBy: row.reviewed_by,
    reviewedAt: row.reviewed_at,
    entries,
  };
}

async function getEntries(batchId) {
  const { rows } = await pool.query(
    'SELECT roblox_user_id, amount FROM point_entries WHERE batch_id = $1 ORDER BY id',
    [batchId],
  );

  return rows.map((row) => ({ robloxUserId: row.roblox_user_id, amount: row.amount }));
}

async function getBatch(batchId) {
  const { rows } = await pool.query('SELECT * FROM point_batches WHERE id = $1', [batchId]);

  return rows[0] ? toBatch(rows[0], await getEntries(batchId)) : null;
}

// Creates a pending batch with its entries in one transaction.
// Sending the same idempotency key again returns the existing batch with created = false.
async function createBatch({ clanId, idempotencyKey, jobId, reason, entries }) {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const inserted = await client.query(
      `INSERT INTO point_batches (clan_id, idempotency_key, job_id, reason)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (clan_id, idempotency_key) DO NOTHING
       RETURNING *`,
      [clanId, idempotencyKey, jobId, reason],
    );

    if (inserted.rows.length === 0) {
      await client.query('ROLLBACK');

      const { rows } = await pool.query(
        'SELECT id FROM point_batches WHERE clan_id = $1 AND idempotency_key = $2',
        [clanId, idempotencyKey],
      );

      return { batch: await getBatch(rows[0].id), created: false };
    }

    await client.query(
      `INSERT INTO point_entries (batch_id, clan_id, roblox_user_id, amount)
       SELECT $1, $2, t.user_id, t.amount
       FROM unnest($3::bigint[], $4::int[]) AS t(user_id, amount)`,
      [inserted.rows[0].id, clanId, entries.map((e) => e.robloxUserId), entries.map((e) => e.amount)],
    );

    await client.query('COMMIT');

    return { batch: toBatch(inserted.rows[0], entries), created: true };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

// Atomically moves a pending batch to its final status. Returns null when it was already reviewed.
async function reviewBatch({ batchId, status, reviewerDiscordId }) {
  const { rows } = await pool.query(
    `UPDATE point_batches
     SET status = $2, reviewed_by = $3, reviewed_at = now()
     WHERE id = $1 AND status = 'pending'
     RETURNING *`,
    [batchId, status, reviewerDiscordId],
  );

  return rows[0] ? toBatch(rows[0], await getEntries(batchId)) : null;
}

async function setReviewMessage(batchId, channelId, messageId) {
  await pool.query(
    'UPDATE point_batches SET review_channel_id = $2, review_message_id = $3 WHERE id = $1',
    [batchId, channelId, messageId],
  );
}

// Approved points count toward the balance. Pending points are only reported separately.
async function getBalance(clanId, robloxUserId) {
  const { rows } = await pool.query(
    `SELECT
       COALESCE(SUM(e.amount) FILTER (WHERE b.status = 'approved'), 0) AS approved,
       COALESCE(SUM(e.amount) FILTER (WHERE b.status = 'pending'), 0) AS pending,
       COUNT(*) FILTER (WHERE b.status = 'pending') AS pending_entries
     FROM point_entries e
     JOIN point_batches b ON b.id = e.batch_id
     WHERE e.clan_id = $1 AND e.roblox_user_id = $2`,
    [clanId, robloxUserId],
  );

  return {
    approved: Number(rows[0].approved),
    pending: Number(rows[0].pending),
    pendingEntries: Number(rows[0].pending_entries),
  };
}

// Sets the approved points of a player to an exact value, by recording the difference as an approved batch with one
// entry (negative when the points go down). It runs in one transaction, one adjustment at a time per player, so the
// difference is worked out from the real balance. Returns { previous, current, changed }.
async function setApprovedBalance({ clanId, robloxUserId, target, delta, max, reason, reviewer }) {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`points:${clanId}:${robloxUserId}`]);

    const { rows } = await client.query(
      `SELECT COALESCE(SUM(e.amount), 0) AS approved
       FROM point_entries e
       JOIN point_batches b ON b.id = e.batch_id
       WHERE e.clan_id = $1 AND e.roblox_user_id = $2 AND b.status = 'approved'`,
      [clanId, robloxUserId],
    );

    const previous = Number(rows[0].approved);
    // With a delta (add or remove) the goal comes from the real balance, inside the same lock, and stays from 0 to max.
    const goal = delta === undefined ? target : Math.min(Math.max(previous + delta, 0), max);
    const difference = goal - previous;

    if (difference !== 0) {
      const batch = await client.query(
        `INSERT INTO point_batches (clan_id, idempotency_key, reason, status, reviewed_by, reviewed_at)
         VALUES ($1, $2, $3, 'approved', $4, now())
         RETURNING id`,
        [clanId, `adjust-${crypto.randomUUID()}`, reason, reviewer],
      );

      await client.query('INSERT INTO point_entries (batch_id, clan_id, roblox_user_id, amount) VALUES ($1, $2, $3, $4)', [
        batch.rows[0].id,
        clanId,
        robloxUserId,
        difference,
      ]);
    }

    await client.query('COMMIT');

    return { previous, current: goal, changed: difference !== 0 };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { getBatch, createBatch, reviewBatch, setReviewMessage, getBalance, setApprovedBalance };
