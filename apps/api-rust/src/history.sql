CREATE TABLE IF NOT EXISTS query_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    tab_id TEXT NOT NULL,
    sql TEXT NOT NULL,
    -- Record the requested ID even when the connection is missing.
    server_connection_id INTEGER NOT NULL,
    connection_id TEXT,
    dbname TEXT,
    submitted_at_ms INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'dispatched',
    error_message TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at TEXT
);
