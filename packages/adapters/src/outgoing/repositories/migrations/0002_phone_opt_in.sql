-- Existing phone jobs predate explicit channel authorization: retain but never auto-release.
ALTER TABLE messages ADD COLUMN IF NOT EXISTS phone_opt_in BOOLEAN NOT NULL DEFAULT FALSE;
INSERT INTO schema_migrations(version) VALUES(2) ON CONFLICT DO NOTHING;
