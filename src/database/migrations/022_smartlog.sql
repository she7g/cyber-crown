-- The smartlog can be turned off: points then count right away, without review.
ALTER TABLE clans ADD COLUMN smartlog_enabled BOOLEAN NOT NULL DEFAULT TRUE;

-- The reviewer role became the smartlog.review permission, so whoever could review still can.
INSERT INTO permission_grants (clan_id, permission, subject_type, subject_id)
SELECT id, 'smartlog.review', 'role', reviewer_role_id FROM clans WHERE reviewer_role_id IS NOT NULL
ON CONFLICT DO NOTHING;
