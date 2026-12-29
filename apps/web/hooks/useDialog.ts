import { useRef, useState, useCallback, useEffect } from "react";

export function useDialog<T>() {
  const ref = useRef<HTMLDialogElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [params, setParams] = useState<T>({} as any);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onClose = () => {
      setIsOpen(false);
      setParams({} as any);
    };
    el.addEventListener("close", onClose);
    return () => el.removeEventListener("close", onClose);
  }, []);

  return {
    ref,
    isOpen,
    params,
    open: useCallback((_params?: T) => {
      ref.current?.showModal();
      setIsOpen(true);
      setParams({ ...(_params ?? ({} as any)) });
    }, []),
    close: useCallback(() => {
      ref.current?.close();
      setIsOpen(false);
    }, []),
  };
}
