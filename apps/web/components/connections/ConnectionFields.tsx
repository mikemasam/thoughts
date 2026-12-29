import { Input } from "@/components/form";
import Dropdown from "@/components/form/Dropdown";
import { useAuthState } from "@/state/auth.ctx";
import { useFormContext, useWatch } from "react-hook-form";
import { z } from "zod";

export const connectionSchema = z.discriminatedUnion("dbtype", [
  z.object({
    dbtype: z.literal("sqlite"),
    name: z.string().trim().min(2, "Enter a name with at least two characters"),
    sqlitePath: z.string().trim().min(1, "Enter the SQLite file path"),
  }),
  z.object({
    dbtype: z.enum(["postgres", "mysql"]),
    name: z.string().trim().min(2, "Enter a name with at least two characters"),
    hostname: z.string().min(1, "Required"),
    port: z.string(),
    dbname: z.string().min(1, "Required"),
    username: z.string().min(1, "Required"),
    password: z.string(),
    clear_password: z.boolean().optional(),
  }),
]).transform((data) => data.dbtype === "sqlite"
  ? { dbtype: data.dbtype, name: data.name, dbname: data.sqlitePath }
  : data
);

const engines = [
  { value: "postgres", label: "PostgreSQL" },
  { value: "mysql", label: "MySQL" },
  { value: "sqlite", label: "SQLite" },
];

export default function ConnectionFields({
  databasePlaceholder,
  originalType,
}: { databasePlaceholder?: string; originalType?: string }) {
  const dbtype = useWatch({ name: "dbtype" });
  const { register } = useFormContext();
  const isMysql = dbtype === "mysql";
  const config = useAuthState((s) => s.config);
  const options = engines.filter(({ value }) => {
    const sqlite = value === "sqlite";
    if (originalType && (originalType === "sqlite") !== sqlite) return false;
    return config.databases.includes(value) && (!sqlite || config.sqlite);
  });

  return (
    <>
      <section className="space-y-4 rounded-xl p-4 sm:p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="min-w-0 space-y-1.5">
            <Input name="name" label="Name" autoFocus hint="A name you’ll recognize in your connection list, such as Local development." />
          </div>
          <div className="min-w-0 space-y-1.5">
            <Dropdown
              name="dbtype"
              label="Database Type"
              hint="Choose the database engine for this connection."
              options={options}
            />
          </div>
        </div>

        {dbtype === "sqlite" ? (
          <Input
            name="sqlitePath"
            label="SQLite file path"
            placeholder="/data/reports/sales.db"
            hint="Enter the full path to an existing SQLite file on the machine running the server."
          />
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,0.72fr)]">
              <div className="min-w-0 space-y-1.5">
                <Input name="hostname" label="Host" className="flex-1" hint="The server’s hostname or IP address. Use localhost for a database on the machine running the app server." />
              </div>
              <div className="min-w-0 space-y-1.5">
                <Input name="port" label="Port ~ 0 for default" hint="Use 0 for the engine’s default, 5432 for PostgreSQL or 3306 for MySQL." />
              </div>
            </div>
            <Input
              name="dbname"
              label="Database"
              placeholder={isMysql ? undefined : databasePlaceholder}
              hint={isMysql
                ? "Enter the name of the MySQL database you want to connect to."
                : "Use postgres, the default system database for PostgreSQL."}
            />
          </>
        )}
      </section>

      {dbtype !== "sqlite" && (
        <section className="space-y-4 rounded-xl border border-border bg-surface p-4 sm:p-5">
          <div className="flex items-center gap-3">
            <span aria-hidden="true" className="material-symbols-outlined rounded-lg bg-accent/10 p-2 !text-lg text-accent">key</span>
            <h3 className="text-sm font-semibold text-text">Credentials</h3>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="min-w-0 space-y-1.5">
              <Input name="username" label="User" className="flex-1" hint="The database account with access to the selected database." />
            </div>
            <div className="min-w-0 space-y-1.5">
              <Input
                name="password"
                label="Password"
                type="password"
                autoComplete="new-password"
                className="flex-1"
                hint={originalType
                  ? "Leave blank to reuse the password for the same server and user."
                  : "Thoughts stores this password in the local database as plain text."}
              />
              {originalType && (
                <label className="flex items-center gap-2 text-xs text-text-muted">
                  <input type="checkbox" {...register("clear_password")} />
                  Clear saved password
                </label>
              )}
            </div>
          </div>
        </section>
      )}
    </>
  );
}
