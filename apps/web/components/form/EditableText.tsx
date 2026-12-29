import { useRef, useState } from "react";

export default function EditableText({
  text,
  className,
  onChange: handleOnChange,
}: {
  className?: string;
  text: string;
  onChange: Function;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(text);
  const inputRef = useRef<any>(null);

  function startEditing() {
    setDraft(text);
    setEditing(true);

    setTimeout(() => inputRef.current?.focus(), 0);
  }

  function save() {
    handleOnChange?.(draft);
    setEditing(false);
  }

  function cancel() {
    setDraft(text);
    setEditing(false);
  }

  if (editing) {
    return (
      <input
        ref={inputRef}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            save();
            e.preventDefault();
            e.stopPropagation();
          }
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            cancel();
          }
        }}
        className={`border-none hover:border-none focus:border-none w-full px-2 py-1 ${className}`}
      />
    );
  }

  return (
    <div onDoubleClick={startEditing} className={className}>
      {text}
    </div>
  );
}
