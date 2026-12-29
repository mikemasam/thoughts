import { databases } from "../query/connection.ts";
import { Router } from "express";
import z from "zod";
import db from "../db/db.ts";
import { Util } from "../lib/util.ts";
import {
  accountFields,
  auth_middleware,
  generate_auth_session,
  revokeSession,
} from "../lib/auth.ts";
import { type User } from "../types.ts";
import { Sec } from "../lib/sec.ts";
import { args, config } from "../lib/args.ts";
import type { Knex } from "knex";

const authenticate_api = Router();

const executable = process.platform === "win32" ? ".\\thoughts.exe" : "./thoughts";
const registrationCommand = Util.isPackaged()
  ? `${executable}${args.server || args.serve ? " --server" : ""} --allow-registration`
  : "npm run dev:sqlite -- --allow-registration";
const registrationClosed = `Registration is closed. Ask the administrator to restart Thoughts with ${registrationCommand} to allow one more account, then reload this page.`;
let accountLimit = 1;

async function accountCount(connection: Knex = db) {
  const [row] = await connection("users").count({ total: "*" });
  return Number(row.total);
}

export async function configureRegistration() {
  accountLimit = args["allow-registration"] && config.auth.create_account ? (await accountCount()) + 1 : 1;
}

authenticate_api.get(
  "/account",
  (req, res, next) => auth_middleware(req, res, next, false),
  (req: any, res: any) => {
    const user = req.$session?.user;
    if (!user) return res.$error("Login required");
    res.$ok(accountFields(user), "Authentication successful.");
  },
);

authenticate_api.post("/logout", async (req, res: any) => {
  await revokeSession(req);
  res.$ok(null, "Signed out.");
});

authenticate_api.post("/login", async (req, res: any) => {
  if (!config.auth.login) return res.$error("Login disabled");
  const userSchema = z.object({
    email: z.string().min(2),
    password: z.string().min(2),
  });
  const body = userSchema.safeParse(req.body);
  if (!body.success) {
    return res.$error(body.error);
  }
  const user: User = await db("users").where("email", body.data.email).first();
  if (!user) {
    return res.$error("Invalid username or password");
  }
  if (!Util.verify(user.password_hash, body.data.password)) {
    return res.$error("Invalid username or password");
  }
  const umk = Sec.unlockUmk(user, body.data.password);
  const session = await generate_auth_session(user, umk);
  res.$created(session, "Authentication successful.");
});

authenticate_api.post("/signup", async (req, res: any) => {
  if (!config.auth.create_account) return res.$error("Create account disabled");
  if (await accountCount() >= accountLimit) return res.$error(registrationClosed, null, 403);
  const userSchema = z.object({
    name: z.string().min(2),
    email: z.string().min(2),
    password: z.string().min(2),
    confirm_password: z.string().min(2),
  });
  const body = userSchema.safeParse(req.body);
  if (!body.success) {
    return res.$error(body.error);
  }
  if (body.data.password != body.data.confirm_password) {
    return res.$error("Password does not match");
  }

  const dup = await db("users").where("email", body.data.email).first();
  if (dup) {
    return res.$error("Account with same email already exists.");
  }

  const new_user = {
    name: body.data.name,
    email: body.data.email,
    password_hash: Util.hash(body.data.password),
    umk: "",
  };
  new_user.umk = Sec.genUmk(body.data.password, new_user.password_hash);

  const umk = Sec.unlockUmk(new_user, body.data.password);
  const session = await db.transaction(async (trx) => {
    // Another signup may have completed while this request was being validated.
    if (await accountCount(trx) >= accountLimit) return null;
    const [user] = await trx("users").insert(new_user, ["id", "name", "email"]);
    return generate_auth_session(user, umk, trx);
  });
  if (!session) return res.$error(registrationClosed, null, 403);
  res.$created(session, "Account created successful.");
});

authenticate_api.get("/config", async (req: any, res: any) => {
  const web_config: any = {
    appname: config.appname,
    sqlite: true,
    databases,
    auth: {
      login: config.auth.login,
      create_account: config.auth.create_account,
      registration_message: config.auth.create_account && await accountCount() >= accountLimit
        ? registrationClosed : undefined,
    },
  };
  res.$ok(web_config, "Authentication successful.");
});

export default authenticate_api;
