import {
  convertToModelMessages,
  createGateway,
  pipeUIMessageStreamToResponse,
  stepCountIs,
  streamText,
  tool,
  toUIMessageStream,
  type UIMessage,
} from "ai";
import { type Request, Router } from "express";
import { config } from "../lib/args.ts";
import z from "zod";
import { drivers, load_connection } from "../query/connection.ts";
import chats_api from "./chats.ts";
import { logger } from "../lib/logger.ts";
import { type ChatRow, find_chat_by_id, save_chat_message } from "./util.ts";
import { find_session_by_id } from "../tool/util.ts";

const ai_api = Router();

const gateway = createGateway({
  apiKey: config.ai.vercel.api_key,
});

const log = (requestId: string, event: string, data = {}) => {
  console.log(`[CHAT:${requestId}] ${event}`, {
    timestamp: new Date().toISOString(),
    ...data,
  });
};
const sqlTool = (chat: ChatRow, session: any) => ({
  description:
    "Run sql query to a connected database server, query results is caped at 10 records, render reponse in use friendly way, result structure is not to be rendered to user",
  inputSchema: z.object({
    sql: z.string(),
    sql_description: z.string(),
  }),
  execute: async (params: any) => {
    logger.log(`AITOOL: `, params);
    const [con, con_message] = await load_connection(
      session.server_connection_id,
      chat.id,
      session.dbname,
      chat.user_id,
    )
      .then((c) => [c, null])
      .catch((e) => {
        console.log(e);
        return [null, e];
      });
    if (!con) {
      return { rows: null, error: con_message, message: "Failed" };
    }
    const data = await con!.query({
      sql: params.sql,
      values: [],
      limit: 10,
    });
    return { rows: data.rows, error: data.error, message: data.message };
  },
});
ai_api.post("/chat", async (req: Request, res: any) => {
  const startedAt = Date.now();
  const parsed_body = z
    .object({
      chat_id: z.uuid(),
      session_id: z.number(),
    })
    .safeParse(req.body);
  if (!parsed_body.success) return res.$error(parsed_body.error);
  const user_id = (req as any).$session.user.id;
  const chat = await find_chat_by_id(parsed_body.data.chat_id, user_id);
  if (!chat || chat.session_id !== parsed_body.data.session_id) {
    return res.$error("Chat not found", null, 404);
  }
  const session = await find_session_by_id(chat.session_id, user_id);
  if (!session) return res.$error("Session not found", null, 404);

  const { messages }: { messages: UIMessage[] } = await req.body;
  const latestMessage = messages[messages.length - 1];
  if (latestMessage?.role == "user") {
    await save_chat_message(chat.id, latestMessage);
  }

  const system_dict = {
    server_name: session.server_name,
    server_type: session.server_dbtype,
    database_name: drivers[session.server_dbtype as keyof typeof drivers].aiDatabaseName(session.dbname),
  };
  const result = streamText({
    model: gateway("zai/glm-5.3-flash"),
    system: `You are a helpful assistant. Use tools when necessary, current_connection ${JSON.stringify(system_dict)}.`,
    messages: await convertToModelMessages(messages),
    stopWhen: stepCountIs(10),
    tools: {
      query: tool(sqlTool(chat, session)),
    },
    onError({ error }) {
      logger.error("MODEL_ERROR", {
        error: error instanceof Error ? error.message : String(error),
      });
    },

    onFinish({ finishReason, usage }) {
      logger.log("MODEL_FINISHED", {
        finishReason,
        durationMs: Date.now() - startedAt,
      });
    },
  });
  await pipeUIMessageStreamToResponse({
    response: res,
    stream: toUIMessageStream({
      stream: result.stream,
      generateMessageId: () => crypto.randomUUID(),
      onError(error) {
        logger.error("UI_STREAM_ERROR", {
          error: String(error),
        });
        return "An error occurred while generating the response.";
      },
      async onEnd({ responseMessage }) {
        await save_chat_message(chat.id, responseMessage);
      },
    }),
  });
});
ai_api.use(chats_api);
export default ai_api;
