-- Discord role allowed to review (release or reject) pending points for a clan.
ALTER TABLE clans ADD COLUMN reviewer_role_id TEXT;

-- A batch is one request from the game. It stays "pending" until a reviewer releases or rejects it.
CREATE TABLE point_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clan_id UUID NOT NULL REFERENCES clans(id) ON DELETE CASCADE,
  idempotency_key TEXT NOT NULL,
  job_id TEXT,
  reason TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'expired')),
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_by TEXT,
  reviewed_at TIMESTAMPTZ,
  review_channel_id TEXT,
  review_message_id TEXT,
  UNIQUE (clan_id, idempotency_key)
);

-- One row per player in a batch. A player's balance is the sum of their entries in approved batches.
CREATE TABLE point_entries (
  id BIGSERIAL PRIMARY KEY,
  batch_id UUID NOT NULL REFERENCES point_batches(id) ON DELETE CASCADE,
  clan_id UUID NOT NULL REFERENCES clans(id) ON DELETE CASCADE,
  roblox_user_id BIGINT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount <> 0)
);

CREATE INDEX point_entries_player_idx ON point_entries (clan_id, roblox_user_id);
CREATE INDEX point_entries_batch_idx ON point_entries (batch_id);
CREATE INDEX point_batches_pending_idx ON point_batches (clan_id) WHERE status = 'pending';
