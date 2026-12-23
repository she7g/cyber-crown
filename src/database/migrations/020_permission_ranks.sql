-- Permissions can also be given to clan ranks. subject_id is then the ID of the rank in clan_ranks.
ALTER TABLE permission_grants DROP CONSTRAINT permission_grants_subject_type_check;
ALTER TABLE permission_grants ADD CONSTRAINT permission_grants_subject_type_check CHECK (subject_type IN ('role', 'user', 'rank'));
