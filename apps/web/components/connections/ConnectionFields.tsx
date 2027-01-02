import { Input } from "@/components/form";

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

export default function ConnectionFields({ originalType }: { originalType?: string }) {
  const dbtype = useWatch({ name: "dbtype" });
  const { register } = useFormContext();
  const config = useAuthState(s => s.config);
  const sqlite = dbtype === "sqlite";
  const options = engines.filter(({ value }) =>
    (!originalType || (originalType === "sqlite") === (value === "sqlite")) &&
    config.databases.includes(value) && (value !== "sqlite" || config.sqlite)
  );

  return (
    <div className="connection-fields grid items-start gap-5 @4xl:grid-cols-[1.3fr_1fr]">
      <section className="space-y-5 rounded-xl border border-border p-5 sm:p-6">
        <h2 className="flex items-center gap-2 font-semibold">
          <span aria-hidden className="material-symbols-outlined text-accent">database</span>
          Connection details
        </h2>
        <div className="grid gap-4 @lg:grid-cols-2">
          <Input name="name" label="Connection name" autoFocus placeholder="Local development" />
          <label className="flex flex-col gap-1.5 text-sm font-medium text-text-secondary">
            Database type
            <select {...register("dbtype")} className="h-11 rounded-lg border border-border bg-surface-raised px-3 font-normal text-text focus:outline-accent">
              {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
        </div>
        {sqlite ? (
          <Input name="sqlitePath" label="SQLite file path" placeholder="/data/reports/sales.db"
            hint="Enter the full path to an existing SQLite file on the server." />
        ) : (
          <>
            <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-4">
              <Input name="hostname" label="Host" placeholder="localhost" />
              <Input name="port" label="Port" inputMode="numeric" placeholder={dbtype === "mysql" ? "3306" : "5432"} />
            </div>
            <Input name="dbname" label="Database" placeholder={dbtype === "postgres" ? "postgres" : "Database name"}
              hint={dbtype === "postgres" ? "Use postgres to connect to the default database." : undefined} />
          </>
        )}
      </section>
      {sqlite ? (
        <aside className="rounded-xl bg-surface-raised p-6">
          <h2 className="font-semibold">Opening a file</h2>
          <p className="mt-2 text-sm leading-6 text-text-muted">The server opens the database in place. Edits affect the original file. SQLite requires no username or password.</p>
        </aside>
      ) : (
        <section className="space-y-5 rounded-xl border border-border p-5 sm:p-6">
          <h2 className="flex items-center gap-2 font-semibold">
            <span aria-hidden className="material-symbols-outlined text-accent">key</span>
            Credentials
          </h2>
          <Input name="username" label="Database user" autoComplete="off" />
          <Input name="password" label="Password" type="password" autoComplete="new-password"
            hint={originalType ? "Leave blank to reuse the password for the same server and user." : undefined} />
          {originalType && (
            <label className="flex items-center gap-2 text-sm text-text-muted">
              <input type="checkbox" {...register("clear_password")} /> Clear saved password
            </label>
          )}
          <p className="flex gap-2 rounded-lg bg-surface-raised p-3 text-xs leading-5 text-text-muted">
            <span aria-hidden className="material-symbols-outlined !text-lg">info</span>
            Thoughts stores this password in plain text in its local database.
          </p>
        </section>
      )}
    </div>
  );
}
