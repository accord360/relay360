CREATE TABLE IF NOT EXISTS messages (
    sequence BIGSERIAL UNIQUE NOT NULL,
    tenant TEXT NOT NULL,
    id TEXT NOT NULL,
    idem TEXT NOT NULL,
    payload TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT '"queued"',
    claimed BOOLEAN NOT NULL DEFAULT FALSE,
    provider_id TEXT,
    PRIMARY KEY (tenant, id),
    UNIQUE (tenant, idem)
);
CREATE INDEX IF NOT EXISTS pending_messages ON messages(sequence) WHERE NOT claimed;
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY);
INSERT INTO schema_migrations(version) VALUES (1) ON CONFLICT DO NOTHING;
