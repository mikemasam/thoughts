import { useQueryManagerState } from "@/state/ctx";
import ActionMenu from "../form/ActionMenu";
import { Button } from "../form";

interface AiChatHeaderProps {
  tabId: string;
  busy: boolean;
  messageCount: number;
  onClear: () => void;
  showMcp: boolean;
  onToggleMcp: () => void;
}

export default function AiChatHeader({
  tabId,
  busy,
  messageCount,
  onClear,
  showMcp,
  onToggleMcp,
}: AiChatHeaderProps) {
  const appState = useQueryManagerState();
  const toggleAi = () => {
    appState.updateTab(tabId, (t) => ({
      ...t,
      ai: { ...t.ai, visible: !t.ai.visible },
    }));
  };
  return (
    <div className="flex items-center gap-2 border-b border-border pl-1 pr-4 py-1.5 text-xs text-text-muted select-none shrink-0">
      <span className="material-symbols-outlined text-base">auto_awesome</span>
      <span>AI Assistant</span>
      {busy && (
        <span className="material-symbols-outlined text-sm animate-spin">
          progress_activity
        </span>
      )}
      <span className="flex-1"></span>
      <span aria-hidden="true" className="h-4 w-px shrink-0 bg-border" />
      <Button
        variant="ghost"
        icon="code"
        title="Query API"
        aria-label="Query API"
        aria-pressed={showMcp}
        onClick={onToggleMcp}
      />
      <ActionMenu label="More actions">
        {(close) => (
          <Button
            type="button"
            icon="delete"
            variant="ghost"
            className="w-full py-1.5 text-red-500 hover:bg-surface-hover"
            disabled={showMcp || busy || messageCount === 0}
            onClick={() => {
              close();
              onClear();
            }}
          >
            Clear conversation
          </Button>
        )}
      </ActionMenu>
      <Button
        onClick={toggleAi}
        icon="keyboard_tab"
        variant="icon"
        title="Collapse"
      />
    </div>
  );
}
