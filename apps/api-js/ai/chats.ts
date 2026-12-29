import { Router, type Request } from "express";
import z from "zod";
import type { UIMessage } from "ai";
import db from "../db/db.ts";
import { logger } from "../lib/logger.ts";
import { DateTime } from "luxon";
import { type ChatRow, find_chat_by_session } from "./util.ts";
import { find_session_by_id } from "../tool/util.ts";
import { Mutex } from "async-mutex";

const chats_api = Router();

type ChatMessageRow = {
  id: number;
  chat_id: string;
  message_id: string;
  role: string;
  parts_json: string;
  created_at: string;
  updated_at: string;
};

const chat_id_param_schema = z.object({
  chat_id: z.uuid(),
});

const DEFAULT_MESSAGE_LIMIT = 50;
const MAX_MESSAGE_LIMIT = 200;

async function create_chat(session_id: number, user_id: number) {
  const chat = {
    id: crypto.randomUUID(),
    user_id,
    session_id,
    status: "ACTIVE",
    title: "New chat",
  };
  await db("chats").insert(chat);
  return chat;
}

export async function find_chat_messages(
  chat_id: string,
  limit = DEFAULT_MESSAGE_LIMIT,
) {
  const rows = (await db("chat_messages")
    .where("chat_id", chat_id)
    .orderBy("id", "desc") // increments id = stable insert order
    .limit(limit)) as ChatMessageRow[];
  return rows.reverse().map(
    (row: ChatMessageRow) =>
      ({
        id: row.message_id,
        role: row.role as UIMessage["role"],
        parts: JSON.parse(row.parts_json),
      }) as UIMessage,
  );
}

const current_user_id = (req: Request): number => {
  return (req as any)?.$session?.user?.id!;
};
const limit_of = (req: Request) => {
  const parsed = parseInt(req.query.limit as string, 50);
  if (Number.isNaN(parsed)) return DEFAULT_MESSAGE_LIMIT;
  return Math.min(Math.max(parsed, 1), MAX_MESSAGE_LIMIT);
};

const resume_mutex = new Mutex();
chats_api.post("/resume", async (req: Request, res: any) => {
  const user_id = current_user_id(req);
  if (!user_id) return res.$error("Authentication failed", null, 401);
  const body_schema = z.object({
    session_id: z.number().int(),
  });
  const parsed = body_schema.safeParse(req.body ?? {});
  if (!parsed.success) return res.$error(parsed.error);

  const session = await find_session_by_id(parsed.data.session_id, user_id);
  if (!session) return res.$error("Session not found", null, 404);

  const chat = await resume_mutex.runExclusive(async () => {
    const current = await find_chat_by_session(session.id, user_id);
    return current ?? create_chat(session.id, user_id);
  });
  const messages = await find_chat_messages(chat.id, limit_of(req));

  const total_chats = await db("chats")
    .where("session_id", parsed.data.session_id)
    .where("user_id", user_id)
    .whereNull("deleted_at")
    .count({ total: "*" })
    .first();
  return res.$ok({ messages, chat, total_chats: total_chats?.total }, "Chat");
});

// delete a chat and its messages (soft delete)
chats_api.delete("/chats/:chat_id", async (req: Request, res: any) => {
  const parsed_param = chat_id_param_schema.safeParse(req.params);
  if (!parsed_param.success) return res.$error(parsed_param.error);
  try {
    const user_id = current_user_id(req);
    if (!user_id) return res.$error("Authentication failed", null, 401);
    const { chat_id } = parsed_param.data;
    const deleted = await db("chats")
      .where({ id: chat_id, user_id })
      .whereNull("deleted_at")
      .update({ deleted_at: DateTime.now().toSQL() });
    if (!deleted) return res.$error("Chat not found", null, 404);
    return res.$ok(null, "Chat deleted");
  } catch (error) {
    logger.log("ai.chats.delete.error", { error: String(error) });
    return res.$error("Failed to delete chat", null, 500);
  }
});

// list chats of the current user
chats_api.get("/", async (req: Request, res: any) => {
  try {
    const user_id = current_user_id(req);
    if (!user_id) return res.$error("Authentication failed", null, 401);
    const chats = (await db("chats")
      .where("user_id", user_id)
      .whereNull("deleted_at")
      .orderBy("updated_at", "desc")) as ChatRow[];

    return res.$ok(chats);
  } catch (error) {
    logger.log("ai.chats.list.error", { error: String(error) });
    return res.$error("Failed to list chats", null, 500);
  }
});
export default chats_api;
