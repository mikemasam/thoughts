use crate::{App, Reply, connections, error, network, ok, sqlite};
use axum::{
    Extension,
    extract::{Path, Query, State},
};
use serde::Deserialize;
use serde_json::json;

#[derive(Deserialize)]
pub struct Request {
    section: String,
    dbname: Option<String>,
}

// Only fetch the selected section. Monitoring must never share a transaction
// with an editor or use credentials other than the owner's saved connection.
pub async fn show(
    State(app): State<App>,
    Extension(user): Extension<i64>,
    Path(id): Path<i64>,
    Query(request): Query<Request>,
) -> Result<Reply, Reply> {
    let profile = connections::profile(&app, user, id).await?;
    let name = profile.database_name(request.dbname.as_deref());
    let sql = match (profile.dbtype.as_str(), request.section.as_str()) {
        ("postgres", "overview") => "
            SELECT current_database() AS database_name, current_user AS database_user,
                current_setting('server_version') AS server_version,
                inet_server_addr()::text AS server_address, inet_server_port() AS port,
                current_setting('TimeZone') AS time_zone,
                pg_postmaster_start_time() AS started_at,
                pg_size_pretty(pg_database_size(datname)) AS database_size,
                pg_encoding_to_char(encoding) AS encoding, datcollate AS collation,
                pg_is_in_recovery() AS in_recovery,
                current_setting('max_connections') AS server_connection_limit,
                (SELECT count(*) FROM pg_catalog.pg_stat_activity
                 WHERE datname=current_database() AND pid<>pg_backend_pid()) AS other_sessions
            FROM pg_catalog.pg_database WHERE datname=current_database()",
        ("postgres", "statistics") => "
            SELECT xact_commit AS commits, xact_rollback AS rollbacks, deadlocks,
                blks_read AS disk_reads, blks_hit AS cache_hits,
                tup_returned AS rows_returned, tup_fetched AS rows_fetched,
                tup_inserted AS inserts, tup_updated AS updates, tup_deleted AS deletes,
                temp_files, pg_size_pretty(temp_bytes) AS temporary_data, stats_reset
            FROM pg_catalog.pg_stat_database WHERE datname=current_database()",
        ("postgres", "queries") => "
            SELECT pid, usename AS username,
                round(extract(epoch FROM (clock_timestamp()-query_start))::numeric, 2) AS seconds,
                wait_event_type, wait_event, pg_blocking_pids(pid)::text AS blocked_by, query
            FROM pg_catalog.pg_stat_activity
            WHERE datname=current_database() AND pid<>pg_backend_pid() AND state='active'
            ORDER BY query_start LIMIT 101",
        ("postgres", "sessions") => "
            SELECT pid, usename AS username, state, application_name, client_addr::text AS client,
                backend_start AS connected_at, xact_start AS transaction_start, wait_event
            FROM pg_catalog.pg_stat_activity
            WHERE datname=current_database() AND pid<>pg_backend_pid()
            ORDER BY state, backend_start LIMIT 101",
        ("postgres", "statements") => "
            SELECT calls, rows, shared_blks_hit AS cache_hits, shared_blks_read AS disk_reads, query
            FROM pg_stat_statements WHERE dbid=(SELECT oid FROM pg_catalog.pg_database
            WHERE datname=current_database()) ORDER BY calls DESC LIMIT 101",
        ("mysql", "overview") => "
            SELECT DATABASE() AS database_name, CURRENT_USER() AS database_user,
                VERSION() AS server_version, @@hostname AS server_address, @@port AS port,
                @@session.time_zone AS time_zone, @@character_set_database AS encoding,
                @@collation_database AS collation, @@max_connections AS server_connection_limit,
                @@global.read_only AS server_read_only,
                (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE()) AS objects,
                (SELECT ROUND(SUM(data_length+index_length)/1048576,2) FROM information_schema.tables
                 WHERE table_schema=DATABASE()) AS database_size_mb",
        ("mysql", "statistics") => "
            SHOW GLOBAL STATUS WHERE Variable_name IN ('Uptime','Connections','Threads_connected',
            'Threads_running','Queries','Slow_queries','Aborted_connects','Bytes_received',
            'Bytes_sent','Innodb_row_lock_waits','Created_tmp_disk_tables')",
        ("mysql", "sessions") => "
            SELECT ID, USER, HOST, DB, COMMAND, TIME AS seconds, STATE
            FROM information_schema.processlist WHERE ID<>CONNECTION_ID() AND DB=DATABASE()
            ORDER BY TIME DESC LIMIT 101",
        ("mysql", "queries") => "
            SELECT ID, USER, TIME AS seconds, STATE, INFO AS query
            FROM information_schema.processlist WHERE ID<>CONNECTION_ID() AND DB=DATABASE()
            AND COMMAND<>'Sleep' AND INFO IS NOT NULL ORDER BY TIME DESC LIMIT 101",
        ("mysql", "statements") => "
            SELECT COUNT_STAR AS calls, SUM_ROWS_SENT AS rows_sent,
                SUM_ROWS_EXAMINED AS rows_examined, DIGEST_TEXT AS statement_text
            FROM performance_schema.events_statements_summary_by_digest
            WHERE SCHEMA_NAME=DATABASE() ORDER BY COUNT_STAR DESC LIMIT 101",
        ("sqlite", "overview") => "
            SELECT sqlite_version() AS sqlite_version,
                count(*) FILTER (WHERE type='table') AS tables,
                count(*) FILTER (WHERE type='index') AS indexes,
                count(*) FILTER (WHERE type='view') AS views,
                count(*) FILTER (WHERE type='trigger') AS triggers
            FROM main.sqlite_schema WHERE name NOT GLOB 'sqlite_*'",
        ("sqlite", "objects") => "
            SELECT name, type, tbl_name AS table_name, sql AS definition
            FROM main.sqlite_schema WHERE name NOT GLOB 'sqlite_*' ORDER BY type, name LIMIT 101",
        _ => return Err(error(400, "Unsupported database activity section")),
    };

    let result = if profile.dbtype == "sqlite" {
        sqlite::query(std::path::Path::new(name), sql, true).await
    } else {
        network::query(&profile, name, sql, true, 100).await
    }
    .map_err(|message| error(400, &message))?;
    Ok(ok(
        json!({
            "database":name, "rows":result["rows"], "columns":result["columns"],
            "truncated":result["truncated"]
        }),
        "Ok",
    ))
}
