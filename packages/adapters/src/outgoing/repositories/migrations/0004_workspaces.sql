CREATE TABLE IF NOT EXISTS workspace_users (
 id TEXT PRIMARY KEY, issuer TEXT NOT NULL, subject TEXT NOT NULL, email TEXT NOT NULL,
 UNIQUE(issuer,subject)
);
CREATE TABLE IF NOT EXISTS workspaces (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, branding TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS workspace_members (
 workspace TEXT NOT NULL REFERENCES workspaces(id), user_id TEXT NOT NULL REFERENCES workspace_users(id),
 role TEXT NOT NULL CHECK(role IN ('owner','admin','editor','viewer')), PRIMARY KEY(workspace,user_id)
);
CREATE TABLE IF NOT EXISTS workspace_invites (
 fingerprint TEXT PRIMARY KEY, workspace TEXT NOT NULL REFERENCES workspaces(id), email TEXT NOT NULL,
 role TEXT NOT NULL CHECK(role IN ('admin','editor','viewer')), expires_at TIMESTAMPTZ NOT NULL
);
CREATE TABLE IF NOT EXISTS workspace_keys (
 id TEXT PRIMARY KEY, workspace TEXT NOT NULL REFERENCES workspaces(id), name TEXT NOT NULL,
 fingerprint TEXT UNIQUE NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), revoked BOOLEAN NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS workspace_domains (
 workspace TEXT NOT NULL REFERENCES workspaces(id), domain TEXT NOT NULL, challenge TEXT NOT NULL,
 verified_until TIMESTAMPTZ, PRIMARY KEY(workspace,domain)
);
INSERT INTO schema_migrations(version) VALUES(4) ON CONFLICT DO NOTHING;
