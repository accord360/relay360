CREATE TABLE IF NOT EXISTS email_preferences (
    tenant_id TEXT NOT NULL,
    recipient TEXT NOT NULL,
    token TEXT NOT NULL UNIQUE,
    unsubscribed_at TIMESTAMPTZ,
    PRIMARY KEY (tenant_id, recipient)
);
