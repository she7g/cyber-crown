-- Settings of the /clan info panel.
ALTER TABLE clans ADD COLUMN points_emoji TEXT;
ALTER TABLE clans ADD COLUMN reason_required BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE clans ADD COLUMN min_account_age_days INTEGER NOT NULL DEFAULT 0 CHECK (min_account_age_days BETWEEN 0 AND 3650);
