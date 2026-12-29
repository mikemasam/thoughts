import { useState } from "react";
import { api } from "@/api";
import type { QueryTabData } from "@/lib/types";
import { useQueryManagerState } from "@/state/ctx";
import { Button } from "../form";

const queryUrl = () => api.getUri({ url: "/tools/query" });
const connectUrl = () => api.getUri({ url: "/tools/connect" });

const suggestedPrompts = [
  "List the tables I can query.",
  "Show the columns and types in a table I name.",
  "Count the rows in a table I name.",
];

function queryInstructions(tab: QueryTabData) {
  const connection = {
    server_connection_id: tab.server_connection_id,
    ...(tab.server_dbtype === "sqlite" ? {} : { dbname: tab.dbname }),
  };
  const connectBody = JSON.stringify(
    { ...connection, connection_id: null, renew: false },
    null,
    2,
  );
  const queryBody = JSON.stringify(
    {
      tab_id: tab.id,
      ...connection,
      connection_id: "<connection_id>",
      sql: "SELECT 1",
    },
    null,
    2,
  );

  return `Use this HTTP API to run SQL against my database. You need network access to the server. A localhost URL is only reachable from the machine running the API.

Send these headers with both requests:
Content-Type: application/json
Authorization: Bearer <token>

Configure the bearer token privately in the HTTP client. Never paste a login token into chat.

1. Connect first. Replace <connection_id> with data.connection_id from the response.

POST ${connectUrl()}

${connectBody}

2. Run a query. Replace SELECT 1 with the SQL needed for my request. Return the result using data.rows and data.columns. Ask before running SQL that changes data or schema. If the connection is lost, stop and report the failure without retrying the SQL.

POST ${queryUrl()}

${queryBody}

Example requests:
${suggestedPrompts.map((prompt) => `- ${prompt}`).join("\n")}`;
}

export default function McpDocs({ tabId }: { tabId: string }) {
  const tab = useQueryManagerState((state) => state.getTab(tabId));
  const [feedback, setFeedback] = useState("");
  if (!tab) return null;

  const copyInstructions = async () => {
    const currentTab = useQueryManagerState.getState().getTab(tabId);
    if (!currentTab) {
      setFeedback("Open a query tab before copying.");
      return;
    }
    try {
      await navigator.clipboard.writeText(queryInstructions(currentTab));
      setFeedback("Copied.");
    } catch {
      setFeedback("Clipboard access is unavailable.");
    }
  };

  return (
    <section className="min-h-0 flex-1 overflow-y-auto px-4 py-5 text-sm">
      <div className="mx-auto flex max-w-md flex-col gap-5">
        <div className="flex items-start gap-3">
          <span aria-hidden="true" className="material-symbols-outlined rounded-xl bg-accent/10 p-2 text-accent">
            auto_awesome
          </span>
          <div className="min-w-0">
            <h2 className="font-semibold text-text">Query with a chatbot</h2>
            <p className="mt-1 leading-relaxed text-text-muted">
              Paste the instructions into a chatbot that can send HTTP requests to this server, then ask it what SQL to run.
            </p>
          </div>
        </div>

        <div className="divide-y divide-border rounded-xl border border-border bg-surface-raised">
          <div className="flex items-start gap-3 px-3 py-3">
            <span aria-hidden="true" className="material-symbols-outlined rounded-lg bg-accent/10 p-1.5 !text-lg text-accent">
              dns
            </span>
            <div className="min-w-0">
              <h3 className="font-medium text-text">Connect to your database</h3>
              <p className="mt-0.5 break-words text-xs leading-relaxed text-text-muted">
                The chatbot can connect to <span className="font-medium text-text">{tab.dbname}</span> using this tab’s settings.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3 px-3 py-3">
            <span aria-hidden="true" className="material-symbols-outlined rounded-lg bg-accent/10 p-1.5 !text-lg text-accent">
              query_stats
            </span>
            <div className="min-w-0">
              <h3 className="font-medium text-text">Ask questions about your data</h3>
              <p className="mt-0.5 text-xs leading-relaxed text-text-muted">
                The chatbot can run SQL for your question and explain the results in the conversation.
              </p>
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <h3 className="font-medium text-text">Try asking</h3>
          <ul className="list-disc space-y-1 pl-4 text-text-muted">
            {suggestedPrompts.map((prompt) => <li key={prompt}>{prompt}</li>)}
          </ul>
        </div>

        <div className="space-y-2 border-t border-border pt-4">
          <Button icon="content_copy" onClick={copyInstructions}>
            Copy instructions
          </Button>
          <p className="text-xs leading-relaxed text-text-muted">
            The instructions use a token placeholder. Configure authentication privately in your HTTP client.
            Never paste your login token into chat.
          </p>
          <p role="status" className="text-xs text-text-muted">{feedback}</p>
        </div>
      </div>
    </section>
  );
}
