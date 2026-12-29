import { Router } from "express";
import { reader_api } from "./query/route.ts";
import { con_api } from "./tool/connections.ts";
import { tree_api } from "./tool/tree.ts";
import { sessions_api } from "./tool/sessions.ts";
import authenticate_api from "./auth/index.ts";
import { auth_middleware } from "./lib/auth.ts";
import { reader_export_api } from "./query/route.export.ts";
import ai_api from "./ai/index.ts";

const tool_api = Router();
tool_api.use((req, res, next) => auth_middleware(req, res, next));
tool_api.use(reader_api);
tool_api.use(con_api);
tool_api.use(tree_api);
tool_api.use(sessions_api);
tool_api.use("/generate", ai_api);

const api = Router();
api.use("/tools", tool_api);
api.use("/auth", authenticate_api);
api.use("/open/tools", reader_export_api);
export default api;
