import path from "path";
import { Helpers } from "../lib/helpers.ts";

const isInKnex =
  process.argv.filter((a) => a.indexOf("migrate") != -1).length > 0;
let db_filename = "thoughts.db";
if (Helpers.isPackaged()) {
  db_filename = path.join(Helpers.getConfigDir(), "thoughts.db");
} else if (isInKnex) {
  db_filename = path.join(process.cwd(), "../../../thoughts.db");
} else {
  db_filename = path.join(process.cwd(), "../../thoughts.db");
}
let migration_path = "";

if (Helpers.isPackaged()) {
  /*
  migration_path = path.join(
    Util.isElectron().getAppPath(),
    "dist/app/db/migrations",
  );
  */
  migration_path = path.join(import.meta.dirname, "migrations");
} else if (isInKnex) {
  migration_path = path.join(process.cwd(), "/migrations");
} else {
  migration_path = path.join(process.cwd(), "/db/migrations");
}

export const db_config = {
  db_filename,
  migration_path,
};
if (isInKnex) {
  console.log(db_config);
}

/** @type {import('knex').Knex.Config} */
const config = {
  client: "sqlite3",
  useNullAsDefault: false,
  connection: {
    filename: db_filename,
  },
  migrations: {
    directory: migration_path,
  },
  loadExtensions: [".js"],
};

export default config;
