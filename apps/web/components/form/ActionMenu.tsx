import { useRef, useState, type ReactNode } from "react";

interface ActionMenuProps {
  label: string;
  icon?: string;
  children: (close: () => void) => ReactNode;
}

export default function ActionMenu({ label, icon = "more_horiz", children }: ActionMenuProps) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);

  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };

  return (
    <div
      className="relative"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        event.stopPropagation();
        close();
      }}
    >
      <button
        ref={trigger}
        type="button"
        title={label}
        aria-label={label}
        aria-expanded={open}
        className="flex size-6 items-center justify-center rounded border border-border/20 bg-surface hover:bg-surface-hover"
        onClick={() => setOpen((visible) => !visible)}
      >
        <span aria-hidden="true" className="material-symbols-outlined !text-lg">{icon}</span>
      </button>
      {open && (
        <div className="absolute right-0 top-full z-20 mt-1 w-max rounded-lg border border-border bg-surface p-1 shadow-lg">
          {children(close)}
        </div>
      )}
    </div>
  );
}
