CREATE TABLE IF NOT EXISTS network_connections (
    server_connection_id INTEGER PRIMARY KEY REFERENCES server_connections(id) ON DELETE CASCADE,
    hostname TEXT NOT NULL,
    port INTEGER NOT NULL,
    username TEXT NOT NULL,
    password TEXT NOT NULL
);
