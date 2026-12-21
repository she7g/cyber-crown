-- The points are called XP now. New clans start with that name, and the clans that still had the old default ("Vortons")
-- are renamed. A clan that chose its own name with /clan config keeps it.
ALTER TABLE clans ALTER COLUMN points_label SET DEFAULT 'XP';
UPDATE clans SET points_label = 'XP' WHERE points_label = 'Vortons';
