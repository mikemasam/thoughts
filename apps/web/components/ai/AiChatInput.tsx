import { useEffect, useRef, useState } from "react";

interface AiChatInputProps {
  /** true while the chat is generating; turns send into stop */
  busy: boolean;
  onSend: (text: string) => void;
  onStop: () => void;
}

export default function AiChatInput({
  busy,
  onSend,
  onStop,
}: AiChatInputProps) {
  const [input, setInput] = useState("");
  const textRef = useRef<HTMLTextAreaElement>(null);

  // auto-grow textarea (cap ~6 rows)
  useEffect(() => {
    const el = textRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
  }, [input]);

  const send = () => {
    const text = input.trim();
    if (!text || busy) return;
    onSend(text);
    setInput("");
  };

  return (
    <div className="flex items-end gap-2 rounded-xl border border-border bg-surface focus-within:border-accent transition-colors">
      <textarea
        ref={textRef}
        className="flex-1 resize-none bg-transparent px-3 py-2 text-sm text-text outline-none placeholder:text-text-muted/70 max-h-36"
        rows={1}
        value={input}
        disabled={busy}
        placeholder={busy ? "Loading…" : "Message…"}
        onChange={(e) => setInput(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            send();
          }
        }}
      />
      <button
        className={`mb-1 mr-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg cursor-pointer transition-colors ${
          busy
            ? "text-text-muted hover:bg-surface-hover hover:text-text"
            : "bg-accent text-white hover:bg-accent/90 disabled:opacity-40"
        }`}
        onClick={busy ? onStop : send}
        disabled={!busy && !input.trim()}
        title={busy ? "Stop" : "Send"}
      >
        <span className="material-symbols-outlined text-lg">
          {busy ? "stop" : "arrow_upward"}
        </span>
      </button>
    </div>
  );
}
