import { useEffect, useRef } from "react";
import type { UIMessage } from "ai";
import AiChatMessagePart from "./AiChatMessagePart";

interface AiChatListProps {
  messages: UIMessage[];
  /** e.g. "ready" | "submitted" | "streaming" */
  status: string;
  error?: { message?: string } | null;
  busy: boolean;
  onPrompt: (prompt: string) => void;
  sql?: string;
  queryError?: string;
}

export default function AiChatList({
  messages,
  status,
  error,
  busy,
  onPrompt,
  sql,
  queryError,
}: AiChatListProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const pinnedRef = useRef(true);
  const prompts = [
    {
      label: "Help me write a query",
      text: "Help me write a SQL query. Ask me what I want to find and which tables to use.",
    },
    sql?.trim()
      ? { label: "Explain this query", text: `Explain what this SQL query does:\n\n${sql}` }
      : { label: "Explore my database", text: "How can I explore the tables and columns in my database?" },
    queryError?.trim() && {
      label: "Explain this error",
      text: `Explain this query error and help me fix it:\n\n${queryError}`,
    },
  ];

  // follow output while the user is pinned to the bottom
  useEffect(() => {
    if (pinnedRef.current)
      listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages, status]);

  return (
    <div
      ref={listRef}
      onScroll={(e) => {
        const el = e.currentTarget;
        pinnedRef.current =
          el.scrollHeight - el.scrollTop - el.clientHeight < 40;
      }}
      className="flex-1 min-h-0 overflow-y-auto px-4 py-4"
    >
      {messages.length === 0 ? (
        <div className="flex h-full flex-col items-center justify-center gap-2 select-none">
          <span className="material-symbols-outlined text-3xl text-text-muted/50">
            auto_awesome
          </span>
          <span className="text-sm text-text-muted">Ask AI</span>
          <div className="mt-2 flex flex-wrap justify-center gap-2">
            {prompts.map((prompt) => prompt && (
              <button
                key={prompt.label}
                type="button"
                disabled={busy}
                onClick={() => onPrompt(prompt.text)}
                className="rounded-full border border-border bg-surface px-3 py-1.5 text-xs text-text-muted hover:bg-surface-hover hover:text-text disabled:opacity-50"
              >
                {prompt.label}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="mx-auto flex max-w-2xl flex-col gap-5">
          {messages.map((message) => {
            const isUser = message.role === "user";
            return (
              <article
                key={message.id}
                aria-label={isUser ? "Your message" : "Assistant message"}
                className={isUser ? "flex min-w-0 justify-end" : "min-w-0"}
              >
                {!isUser && (
                  <div className="mb-2 flex items-center gap-2 text-xs font-medium text-text-muted">
                    <span aria-hidden="true" className="material-symbols-outlined rounded-md bg-accent/10 p-1 !text-sm text-accent">
                      auto_awesome
                    </span>
                    AI Assistant
                  </div>
                )}
                <div className={isUser
                  ? "flex min-w-0 max-w-[90%] flex-col gap-2 rounded-2xl rounded-br-sm border border-accent/20 bg-accent/10 px-3 py-2"
                  : "flex min-w-0 flex-col items-start gap-0.5"}
                >
                  {message.parts.map((part, index) => (
                    <AiChatMessagePart key={index} part={part} role={message.role} />
                  ))}
                </div>
              </article>
            );
          })}
        </div>
      )}
      {status === "submitted" && (
        <div className="flex justify-start my-2">
          <div className="flex items-center gap-1 rounded-2xl rounded-bl-md bg-surface-overlay px-3 py-2.5">
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className="h-1.5 w-1.5 rounded-full bg-text-muted/70 animate-bounce"
                style={{ animationDelay: `${-0.3 + i * 0.15}s` }}
              />
            ))}
          </div>
        </div>
      )}
      {error && (
        <div className="my-2 rounded-lg border border-red-500/30 bg-red-500/10 px-2 py-1.5 text-xs text-red-400">
          {error.message ?? String(error)}
        </div>
      )}
    </div>
  );
}
