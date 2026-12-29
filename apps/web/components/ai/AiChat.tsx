import { ai_transport, api } from "@/api";
import { useQueryManagerState } from "@/state/ctx";
import { useChat } from "@ai-sdk/react";
import AiChatHeader from "./AiChatHeader";
import AiChatInput from "./AiChatInput";
import AiChatList from "./AiChatList";
import McpDocs from "./McpDocs";
import { useCallback, useEffect, useState } from "react";

interface AiChatProps {
  tabId: string;
}

const deleteActiveChat = async (chat_id: string) => {
  const res: any = await api.delete(`/tools/generate/chats/${chat_id}`);
  return res.success;
};
const getActiveChat = async (session_id: string) => {
  const res: any = await api.post("/tools/generate/resume", {
    session_id,
  });
  const data = res.data;
  if (!res.success || !data?.chat?.id) {
    return {
      messages: [],
      chat_id: null,
    };
  }
  return {
    messages: res.data.messages,
    chat_id: res.data.chat.id,
  };
};
export default function AiChat({ tabId }: AiChatProps) {
  const [showMcp, setShowMcp] = useState(false);
  const [opts, setOpts] = useState<{ chat_id: null | string }>({
    chat_id: null,
  });
  const { messages, sendMessage, status, error, stop, setMessages } = useChat({
    transport: ai_transport,
  });
  const tab = useQueryManagerState((state) => state.getTab(tabId));
  const busy =
    status === "submitted" || status === "streaming" || !opts.chat_id;

  const loadChat = useCallback(async () => {
    const res = await getActiveChat(tabId);
    setMessages(res.messages);
    setOpts((v) => ({ ...v, chat_id: res.chat_id }));
  }, [tabId, setMessages]);
  useEffect(() => {
    loadChat();
  }, [loadChat]);

  const onClear = async () => {
    if (!opts.chat_id) return;
    await deleteActiveChat(opts.chat_id);
    setOpts((v) => ({ ...v, chat_id: null }));
    loadChat();
  };
  const send = (text: string) => {
    if (busy) return;
    if (!opts.chat_id) return;
    sendMessage(
      { text },
      {
        body: {
          chat_id: opts.chat_id,
          session_id: tabId,
        },
      },
    );
  };

  return (
    <div className="flex h-full w-full min-h-0 flex-col bg-surface/40">
      <AiChatHeader
        tabId={tabId}
        busy={busy}
        messageCount={messages.length}
        onClear={() => onClear()}
        showMcp={showMcp}
        onToggleMcp={() => setShowMcp((visible) => !visible)}
      />
      {showMcp && <McpDocs tabId={tabId} />}
      <div className={showMcp ? "hidden" : "flex min-h-0 flex-1 flex-col"}>
        <AiChatList
          messages={messages}
          status={status}
          error={error}
          busy={busy}
          onPrompt={send}
          sql={tab?.sql}
          queryError={tab?.result.error ? tab.result.message : undefined}
        />
        <div className="border-t border-border px-2 py-2 shrink-0">
          <AiChatInput busy={busy} onSend={send} onStop={stop} />
        </div>
      </div>
    </div>
  );
}
