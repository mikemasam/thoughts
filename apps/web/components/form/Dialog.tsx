import { useEffect, type ReactNode, type RefObject } from "react";
import Button from "./Button";

interface DialogProps {
  dialogRef: RefObject<HTMLDialogElement | null>;
  children: ReactNode;
  isOpen: boolean;
  title: string;
  onClose?: any;
}

export default function Dialog({
  isOpen,
  title,
  dialogRef,
  children,
  onClose,
}: DialogProps) {
  const closeDialog = () => {
    dialogRef.current?.close();
  };
  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    const handler = (e: MouseEvent) => {
      if (e.target === el) {
        el.close();
      }
    };
    el.addEventListener("click", handler);
    return () => el.removeEventListener("click", handler);
  }, [dialogRef]);

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      className="fixed left-1/2 top-1/2 z-50 w-[90vw] -translate-x-1/2 -translate-y-1/2 rounded-lg border border-border bg-surface text-text shadow-xl backdrop:bg-black/50 lg:w-[50vw]"
    >
      {isOpen && (
        <div className="flex items-center justify-between px-5 pt-5">
          <h2 className="text-lg font-semibold text-text">{title}</h2>
          <Button variant="icon" icon="close" onClick={closeDialog} />
        </div>
      )}
      {isOpen && <div className="p-2">{children}</div>}
    </dialog>
  );
}
