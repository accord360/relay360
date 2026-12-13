CREATE TABLE IF NOT EXISTS personal_workspaces (
    user_id TEXT PRIMARY KEY,
    workspace TEXT UNIQUE NOT NULL,
    FOREIGN KEY (workspace, user_id) REFERENCES workspace_members(workspace, user_id)
);
