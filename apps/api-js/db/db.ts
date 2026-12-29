import { args } from "../lib/args.ts";
import { logger } from "../lib/logger.ts";
import knexfile, { db_config } from "./knexfile.js";
import knex from "knex";
const db = knex(knexfile);

logger.log("app.db.start", {
  db_config,
});
const migrate = async () => {
  if (args.debug) {
    return;
  }
  try {
    const out = await db.migrate.latest();
    logger.log("app.migration.run", {
      status: out,
    });
  } catch (error) {
    logger.log("app.migration.run.error", {
      error,
    });
    throw error;
  }
};
export { migrate };
export default db;
