import db from "../db/db.ts";
import { logger } from "../lib/logger.ts";

type QueryHistoryInsert = {
  user_id: number;
  tab_id: string;
  sql: string;
  server_connection_id: number;
  connection_id: string;
  dbname: string;
  submitted_at_ms: number;
};

type QueryHistoryOutcome =
  | { status: "success" }
  | { status: "failed"; error_message: string };

export async function record_query_history(
  entry: QueryHistoryInsert,
): Promise<number | null> {
  try {
    const [id] = await db("query_history").insert({
      ...entry,
      status: "dispatched",
    });
    return id;
  } catch {
    logger.error("Failed to insert query history");
    return null;
  }
}

export async function finish_query_history(
  id: number | null,
  outcome: QueryHistoryOutcome,
): Promise<void> {
  if (id === null) return;
  try {
    await db("query_history").where({ id }).update(outcome);
  } catch {
    logger.error("Failed to update query history", { id });
  }
}
