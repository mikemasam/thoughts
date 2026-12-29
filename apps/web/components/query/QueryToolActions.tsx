import { Button } from "../form";
import { PlayIcon, SpinnerIcon, SelectionIcon } from "../../lib/icons";
import { useQueryManagerState } from "@/state/ctx";

interface QueryToolActionsProps {
  tabId: string;
  running: boolean;
  onRun: (selection_type: string) => void;
}

export default function QueryToolActions({
  tabId,
  running,
  onRun,
}: QueryToolActionsProps) {
  const appState = useQueryManagerState();
  const toggleAi = () => {
    appState.updateTab(tabId, (t) => ({
      ...t,
      ai: { ...t.ai, visible: !t.ai.visible },
    }));
  };

  const Divider = () => <div className="h-4 w-px bg-border" />;
  return (
    <div className="flex items-center gap-3">
      <Button variant="ghost" icon="auto_awesome" onClick={toggleAi}>
        AI
      </Button>
      <Divider />
      <Button variant="ghost" onClick={() => onRun("all")} disabled={running}>
        {running ? <SpinnerIcon /> : <PlayIcon />}
        {running ? "Running" : "Run All"}
      </Button>
      <Divider />
      <Button
        variant="ghost"
        onClick={() => onRun("selection")}
        disabled={running}
      >
        <SelectionIcon />
        Run Selection
      </Button>
    </div>
  );
}
