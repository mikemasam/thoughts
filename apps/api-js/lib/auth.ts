import { createHash, randomBytes } from "node:crypto";
import type { NextFunction, Request } from "express";
import type { Knex } from "knex";
import db from "../db/db.ts";
import { Sec } from "./sec.ts";
import type { User } from "../types.ts";

export function accountFields(user: Pick<User, "id" | "name" | "email">) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
  };
}

function bearerToken(req: Request) {
  return /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(req.headers.authorization ?? "")?.[1];
}

function tokenHash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function generate_auth_session(
  user: Pick<User, "id" | "name" | "email">,
  umk: string,
  connection: Knex = db,
) {
  // The client keeps the random key. A database digest cannot unwrap the UMK.
  const token = randomBytes(32).toString("base64url");
  await connection("auth_sessions").insert({
    user_id: user.id,
    token_hash: tokenHash(token),
    wrapped_umk: Sec.encrypt(token, umk),
  });
  return { token, user: accountFields(user) };
}

async function verifySession(req: Request) {
  const token = bearerToken(req);
  if (!token) return null;

  const row = await db("auth_sessions as s")
    .join("users as u", "u.id", "s.user_id")
    .where("s.token_hash", tokenHash(token))
    .whereNull("s.deleted_at")
    .first("u.id", "u.name", "u.email", "s.wrapped_umk");
  if (!row) return null;

  try {
    const umk = Sec.decrypt(token, row.wrapped_umk);
    return { user: { id: row.id, name: row.name, email: row.email }, umk };
  } catch {
    return null;
  }
}

export async function auth_middleware(
  req: Request,
  res: any,
  next: NextFunction,
  is_required: boolean = true,
) {
  const session = await verifySession(req);
  if (!session && is_required) {
    return res.$error("Authentication failed", null, 401);
  }
  if (session) (req as any).$session = session;
  next();
}

export async function revokeSession(req: Request) {
  const token = bearerToken(req);
  if (token) await db("auth_sessions").where({ token_hash: tokenHash(token) }).del();
}
