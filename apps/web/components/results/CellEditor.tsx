import { useQueryManagerState } from "../../state/ctx";
import Editor, { loader } from "@monaco-editor/react";
import * as monaco from "monaco-editor";
loader.config({ monaco });

interface JSONEditorProps {
  defaultValue: string;
  onChange: (value: string) => void;
  language?: string;
}

export function CellEditor({
  language,
  defaultValue,
  onChange,
}: JSONEditorProps) {
  const theme = useQueryManagerState((s) => s.theme);
  const monacoTheme = theme === "dark" ? "vs-dark" : "vs";

  return (
    <Editor
      height="300px"
      language={language}
      theme={monacoTheme}
      defaultValue={defaultValue ?? ""}
      onChange={(value) => onChange(value ?? "")}
      options={{
        fontSize: 13,
        fontFamily:
          "'JetBrains Mono', 'Fira Code', 'Cascadia Code', 'Consolas', monospace",
        fontLigatures: true,
        minimap: { enabled: false },
        lineNumbers: "off",
        scrollBeyondLastLine: false,
        padding: { top: 12, bottom: 12 },
        wordWrap: "on",
        tabSize: 2,
        renderWhitespace: "selection",
        bracketPairColorization: { enabled: true },
        autoClosingBrackets: "always",
        autoClosingQuotes: "always",
        formatOnPaste: true,
        formatOnType: true,
        suggest: {
          snippetsPreventQuickSuggestions: false,
          showKeywords: true,
          showSnippets: true,
        },
        snippetSuggestions: "inline",
        quickSuggestions: { other: true, comments: true, strings: true },
        acceptSuggestionOnCommitCharacter: true,
        acceptSuggestionOnEnter: "on",
        cursorBlinking: "smooth",
        cursorSmoothCaretAnimation: "on",
        smoothScrolling: true,
        folding: true,
        foldingHighlight: true,
        guides: { bracketPairs: true, indentation: true },
        selectionHighlight: true,
        occurrencesHighlight: "singleFile",
        renderLineHighlight: "none",
      }}
    />
  );
}

export default CellEditor;
