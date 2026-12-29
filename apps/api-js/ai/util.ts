import type { UIMessage } from "ai";
import db from "../db/db.ts";
import { logger } from "../lib/logger.ts";
export async function save_chat_message(chat_id: string, message: UIMessage) {
  logger.log("saving message ", { chat_id, message });
  await db("chat_messages")
    .insert({
      chat_id,
      message_id: message.id,
      role: message.role,
      parts_json: JSON.stringify(message.parts ?? []),
    })
    .onConflict("message_id")
    .merge(["role", "parts_json"])
    .where("chat_messages.chat_id", chat_id);
  await db("chats").where("id", chat_id).update({ updated_at: db.fn.now() });
}

export async function find_chat_by_session(
  session_id: number,
  user_id: number,
) {
  const query = db("chats")
    .where("session_id", session_id)
    .where("user_id", user_id)
    .where("status", "ACTIVE")
    .whereNull("deleted_at");
  return query.first() as Promise<ChatRow | undefined>;
}

export async function find_chat_by_id(chat_id: string, user_id: number) {
  const query = db("chats").where("id", chat_id);
  query.andWhere("user_id", user_id);
  query.andWhere("status", "ACTIVE");
  query.whereNull("deleted_at");
  return query.first() as Promise<ChatRow | undefined>;
}

export type ChatRow = {
  id: string;
  user_id: number;
  session_id: number;
  title: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
};
