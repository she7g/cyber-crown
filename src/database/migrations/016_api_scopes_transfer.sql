-- The access grants of the API key of a clan, chosen by the owner with /apiaccess.
-- Existing clans get what keys could do before grants existed, so nothing stops working.
ALTER TABLE clans ADD COLUMN api_scopes TEXT[] NOT NULL DEFAULT ARRAY['points.submit', 'blacklist.read'];

-- A code the clan owner creates in the current Discord server to move the clan to another one.
-- Only the hash of the code is stored, and a new code replaces the previous one.
CREATE TABLE clan_server_transfers (
  clan_id UUID PRIMARY KEY REFERENCES clans(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX clan_server_transfers_code_idx ON clan_server_transfers (code_hash);
