import { forwardRef, memo, useCallback, useImperativeHandle, useRef } from "react";
import { useQueryManagerState } from "../../state/ctx";
import Editor, {
  type OnMount,
  type BeforeMount,
  loader,
} from "@monaco-editor/react";
import type { editor } from "monaco-editor";
import * as monaco from "monaco-editor";
loader.config({ monaco });

const SQL_KEYWORDS = [
  "SELECT",
  "FROM",
  "WHERE",
  "INSERT",
  "UPDATE",
  "DELETE",
  "CREATE",
  "ALTER",
  "DROP",
  "TABLE",
  "INDEX",
  "VIEW",
  "JOIN",
  "LEFT",
  "RIGHT",
  "INNER",
  "OUTER",
  "ON",
  "AS",
  "AND",
  "OR",
  "NOT",
  "IN",
  "EXISTS",
  "BETWEEN",
  "LIKE",
  "IS",
  "NULL",
  "TRUE",
  "FALSE",
  "ORDER",
  "BY",
  "GROUP",
  "HAVING",
  "LIMIT",
  "OFFSET",
  "DISTINCT",
  "COUNT",
  "SUM",
  "AVG",
  "MIN",
  "MAX",
  "CASE",
  "WHEN",
  "THEN",
  "ELSE",
  "END",
  "UNION",
  "ALL",
  "CROSS",
  "FULL",
  "NATURAL",
  "USING",
  "BEGIN",
  "COMMIT",
  "ROLLBACK",
  "SET",
  "VALUES",
  "INTO",
  "PRIMARY",
  "KEY",
  "FOREIGN",
  "REFERENCES",
  "CONSTRAINT",
  "DEFAULT",
  "CHECK",
  "UNIQUE",
  "CASCADE",
  "RESTRICT",
  "SERIAL",
  "BIGINT",
  "INTEGER",
  "VARCHAR",
  "TEXT",
  "BOOLEAN",
  "TIMESTAMP",
  "DATE",
  "FLOAT",
  "DOUBLE",
  "PRECISION",
  "NUMERIC",
];

let sqlCompletionRegistered = false;

interface SQLEditorProps {
  tabId: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  onRunQuery: (selection_type: string) => void;
}

export type SQLEditorHandle = {
  getSql: (selection_type: string) => string;
  layout: () => void;
  getValue: () => string;
  setValue: (value: string) => void;
};

const SQLEditor = forwardRef<SQLEditorHandle, SQLEditorProps>(
  function SQLEditor({ tabId, defaultValue, onChange, onRunQuery }, ref) {
    const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);

    useImperativeHandle(ref, () => ({
      getSql: (selection_type: string) => {
        const editor = editorRef.current;
        if (!editor) return "";
        if (selection_type == "all") {
          return editor.getValue();
        } else if (selection_type == "selection") {
          const model = editor.getModel();
          if (!model) return "";
          const selection = editor.getSelection();
          if (selection && !selection.isEmpty()) {
            return model.getValueInRange(selection) ?? "";
          }
          const position = editor.getPosition();
          if (!position) return "";
          const totalLines = model.getLineCount();
          const currentLine = position.lineNumber;

          // Expand upward
          let startLine = currentLine;
          while (startLine > 1) {
            const lineText = model.getLineContent(startLine - 1);
            if (lineText.trim() === "") break;
            startLine--;
          }

          // Expand downward
          let endLine = currentLine;
          while (endLine < totalLines) {
            const lineText = model.getLineContent(endLine + 1);
            if (lineText.trim() === "") break;
            endLine++;
          }

          return model.getValueInRange({
            startLineNumber: startLine,
            startColumn: 1,
            endLineNumber: endLine,
            endColumn: model.getLineMaxColumn(endLine),
          });
        }
        return "";
      },
      layout: () => editorRef.current?.layout(),
      getValue: () => editorRef.current?.getValue() ?? "",
      setValue: (value: string) => editorRef.current?.setValue(value),
    }));

    const handleBeforeMount: BeforeMount = useCallback((monaco) => {
      if (sqlCompletionRegistered) return;
      sqlCompletionRegistered = true;
      monaco.languages.registerCompletionItemProvider("sql", {
        triggerCharacters: [" ", ".", "(", ","],
        provideCompletionItems: () => ({
          suggestions: SQL_KEYWORDS.map((kw) => ({
            label: kw,
            kind: 14,
            insertText: kw,
            detail: "keyword",
          })),
        }),
      });
    }, []);

    const handleMount: OnMount = (editor, monaco) => {
      editorRef.current = editor;
      if (useQueryManagerState.getState().activeTabId === tabId) editor.focus();

      editor.addAction({
        id: "run-query",
        label: "Run Query",
        keybindings: [
          monaco.KeyMod.Shift | monaco.KeyCode.Enter,
          monaco.KeyCode.F5,
        ],
        run: () => onRunQuery("all"),
      });
    };
    const change_timer = useRef<any>(undefined);
    const onHandleChange = (value: any) => {
      clearTimeout(change_timer.current);
      change_timer.current = setTimeout(() => {
        onChange?.(value ?? "");
      }, 1000);
    };

    const theme = useQueryManagerState((s) => s.theme);
    const monacoTheme = theme === "dark" ? "vs-dark" : "vs";

    return (
      <div className="h-full min-h-0">
        <Editor
          height="100%"
          defaultLanguage="sql"
          theme={monacoTheme}
          defaultValue={defaultValue ?? ""}
          onChange={onHandleChange}
          beforeMount={handleBeforeMount}
          onMount={handleMount}
          options={{
            fontSize: 16,
            fontFamily:
              "'JetBrains Mono', 'Fira Code', 'Cascadia Code', 'Consolas', monospace",
            fontLigatures: true,
            minimap: { enabled: false },
            lineNumbers: "on",
            lineNumbersMinChars: 3,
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
      </div>
    );
  },
);

export default memo(SQLEditor);
