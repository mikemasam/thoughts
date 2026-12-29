import db from "../db/db.ts";
import { visibleConnections } from "../query/connection.ts";

export function visibleSessions(user_id: number) {
  return db
    .table("session_tabs as s")
    .join(visibleConnections(user_id).as("con"), "con.id", "=", "s.server_connection_id")
    .select([
      "s.*",
      "con.name as server_name",
      "con.username as server_username",
      "con.hostname as server_hostname",
      "con.dbtype as server_dbtype",
    ]);
}

export function find_session_by_id(id: number, user_id: number) {
  return visibleSessions(user_id).where("s.id", id).first();
}
