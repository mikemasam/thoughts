import { Editor } from "@monaco-editor/react";
import { useQueryManagerState } from "../../state/ctx";
import { Button } from "../form";

interface ConfirmSqlChangeDialogProps {
  onConfirm: () => void;
  sql: string;
}

export default function ConfirmSqlChangeDialog({
  sql,
  onConfirm,
}: ConfirmSqlChangeDialogProps) {
  const theme = useQueryManagerState((s) => s.theme);
  const monacoTheme = theme === "dark" ? "vs-dark" : "vs";
  return (
    <div className="gap-5 flex flex-col">
      <Editor
        height="220px"
        defaultLanguage="sql"
        value={sql}
        theme={monacoTheme}
        options={{
          language: "sql",
          readOnly: true,
          scrollBeyondLastLine: false,
          minimap: { enabled: false },
          wordWrap: "on",
          fontSize: 14,
          automaticLayout: true,
          padding: { top: 12, bottom: 12 },
          lineNumbersMinChars: 3,
          tabSize: 2,
          fontFamily:
            "'JetBrains Mono', 'Fira Code', 'Cascadia Code', 'Consolas', monospace",
        }}
      />
      <div className="mt-2 flex justify-end gap-2">
        <Button onClick={() => onConfirm()} variant="default" type="submit">
          Confirm
        </Button>
      </div>
    </div>
  );
}
