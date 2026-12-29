import type { ReactNode } from "react";
import type { UIMessage } from "ai";
import { Streamdown } from "streamdown";
import { code } from "@streamdown/code";

export type AiChatPart = UIMessage["parts"][number];

type AiChatPartProps = {
  part: AiChatPart;
  role: "user" | "assistant" | "system";
};

const OtherPart = ({ part }: AiChatPartProps) => {
  const text = (part as { text?: string }).text;
  if (!text) return null;
  return (
    <div className="whitespace-pre-wrap [overflow-wrap:anywhere] text-sm leading-relaxed text-text">
      {text}
    </div>
  );
};

const TextPart = ({ part, role }: AiChatPartProps) => {
  const text = (part as { text?: string }).text;
  if (!text) return null;
  if (role === "user") return <OtherPart part={part} role={role} />;
  return (
    <div className="w-full min-w-0 py-1 [overflow-wrap:anywhere]">
      <Streamdown className="text-sm leading-relaxed text-text" plugins={{ code }}>
        {text}
      </Streamdown>
    </div>
  );
};

/* ---------------- reasoning ---------------- */

const activityDetails =
  "group max-w-full rounded-full border border-border bg-surface-raised text-xs text-text-muted open:w-full open:rounded-lg";
const activitySummary =
  "flex size-6 cursor-pointer list-none items-center justify-center rounded-full text-[11px] font-medium leading-4 hover:bg-surface-hover hover:text-text group-open:h-auto group-open:w-full group-open:justify-start group-open:gap-1.5 group-open:rounded-t-lg group-open:rounded-b-none group-open:px-2.5 group-open:py-2 [&::-webkit-details-marker]:hidden";
const CollapseArrow = () => (
  <span aria-hidden="true" className="ml-auto hidden group-open:inline-flex">
    <span className="material-symbols-outlined !text-[12px] text-text-muted">
      expand_less
    </span>
  </span>
);

const ReasoningPart = ({ part }: AiChatPartProps) => {
  const text = (part as { text?: string }).text;
  if (!text) return null;
  return (
    <details className={activityDetails}>
      <summary className={activitySummary} aria-label="Thought process" title="Thought process">
        <span aria-hidden="true" className="material-symbols-outlined !text-[12px]">
          psychology
        </span>
        <span className="hidden group-open:inline">Thought process</span>
        <CollapseArrow />
      </summary>
      <div className="whitespace-pre-wrap border-t border-border px-2.5 py-2 leading-relaxed [overflow-wrap:anywhere]">
        {text}
      </div>
    </details>
  );
};

/* ---------------- file ---------------- */

const FilePart = ({ part }: AiChatPartProps) => {
  const { mediaType, url } = part as {
    mediaType?: string;
    url?: string;
  };
  if (mediaType?.startsWith("image/") && url)
    return (
      <img
        src={url}
        alt="attachment"
        className="max-w-[85%] rounded-lg border border-border"
      />
    );
  return null;
};

/* ---------------- tool call ---------------- */

type ToolPart = {
  type: string;
  toolName?: string;
  state?: string;
  input?: unknown;
  output?: unknown;
  errorText?: string;
};

const toolStateLabel: Record<string, string> = {
  "input-streaming": "Preparing",
  "input-available": "Running",
  "output-available": "Done",
  "output-error": "Failed",
};

const ToolCallPart = ({ part }: AiChatPartProps) => {
  const tool = part as unknown as ToolPart;
  const name = tool.toolName ?? tool.type.replace(/^tool-/, "");
  const failed = tool.state === "output-error";
  const done = tool.state === "output-available";
  const status = toolStateLabel[tool.state ?? ""] ?? tool.state;
  const label = status ? `${name} · ${status}` : name;
  return (
    <details
      className={activityDetails}
    >
      <summary className={activitySummary} aria-label={label} title={label}>
          <span
            aria-hidden="true"
            className={`material-symbols-outlined !text-[12px] ${
              failed || done ? "" : "animate-spin"
            }`}
          >
            {failed ? "error" : done ? "check_circle" : "progress_activity"}
          </span>
        <span className="hidden min-w-0 truncate group-open:inline">
          {name}
        </span>
        <span className="ml-auto hidden shrink-0 group-open:inline">
          {status}
        </span>
        <CollapseArrow />
      </summary>
      {tool.input != null && (
        <PartField label="input">{renderValue(tool.input)}</PartField>
      )}
      {(failed || tool.output != null) && (
        <PartField label={failed ? "error" : "output"} failed={failed}>
          {failed ? (tool.errorText ?? "failed") : renderValue(tool.output)}
        </PartField>
      )}
    </details>
  );
};

const PartField = ({
  label,
  failed,
  children,
}: {
  label: string;
  failed?: boolean;
  children: ReactNode;
}) => (
  <div
    className={`border-t border-border bg-surface-overlay/40 px-2.5 py-2 ${
      failed ? "text-red-400 border-red-500/30" : ""
    }`}
  >
    <div className="mb-0.5 opacity-70">{label}</div>
    <pre
      className={`max-h-40 overflow-auto whitespace-pre-wrap break-words ${
        failed ? "text-red-400/90" : ""
      }`}
    >
      {children}
    </pre>
  </div>
);

const renderValue = (value: unknown) =>
  typeof value === "string" ? value : JSON.stringify(value, null, 2);

/* ---------------- dispatcher ---------------- */

export default function AiChatMessagePart({ part, role }: AiChatPartProps) {
  switch (part.type) {
    case "text":
      return <TextPart part={part} role={role} />;
    case "reasoning":
      return <ReasoningPart part={part} role={role} />;
    case "file":
      return <FilePart part={part} role={role} />;
    case "step-start":
      return null;
  }
  if (part.type.startsWith("tool-") || part.type === "dynamic-tool") {
    return <ToolCallPart part={part} role={role} />;
  }
  return <OtherPart part={part} role={role} />;
}
