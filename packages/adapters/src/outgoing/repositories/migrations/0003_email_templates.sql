ALTER TABLE messages ADD COLUMN IF NOT EXISTS delivery_payload TEXT;
CREATE TABLE IF NOT EXISTS email_templates (tenant TEXT NOT NULL, name TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(tenant,name));
INSERT INTO schema_migrations(version) VALUES(3) ON CONFLICT DO NOTHING;
