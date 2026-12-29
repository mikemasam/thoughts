import { useCallback, useEffect, useRef, useState } from "react";

interface UseResizeOptions {
  min?: number;
  max?: number;
  direction: "vertical" | "left" | "right";
  initialValue: number;
}

export function useResize({
  direction,
  initialValue,
  min,
  max,
}: UseResizeOptions) {
  const [size, setSize] = useState(initialValue);
  const dragging = useRef(false);
  const startPos = useRef(0);
  const startSize = useRef(0);
  const pendingSize = useRef<number | null>(null);
  const frame = useRef<number | null>(null);

  const flush = useCallback(() => {
    frame.current = null;
    if (pendingSize.current === null) return;
    setSize(pendingSize.current);
    pendingSize.current = null;
  }, []);

  const handleDragStart = useCallback(
    (e: React.MouseEvent) => {
      const horizontal = direction === "left" || direction === "right";
      e.preventDefault();
      dragging.current = true;
      startPos.current = horizontal ? e.clientX : e.clientY;
      startSize.current = size;
      document.body.style.cursor = horizontal ? "col-resize" : "row-resize";
      document.body.style.userSelect = "none";
    },
    [direction, size],
  );

  const handleMouseMove = useCallback(
    (e: MouseEvent) => {
      if (!dragging.current) return;
      const horizontal = direction === "left" || direction === "right";
      const currentPos = horizontal ? e.clientX : e.clientY;
      const delta = currentPos - startPos.current;
      let newSize =
        direction === "right"
          ? startSize.current - delta
          : startSize.current + delta;
      if (min !== undefined) newSize = Math.max(min, newSize);
      if (max !== undefined) newSize = Math.min(max, newSize);
      pendingSize.current = newSize;
      if (
        frame.current === null &&
        typeof requestAnimationFrame === "function"
      ) {
        frame.current = requestAnimationFrame(flush);
      } else if (frame.current === null) {
        flush();
      }
    },
    [direction, min, max, flush],
  );

  const handleMouseUp = useCallback(() => {
    if (!dragging.current) return;
    dragging.current = false;
    if (frame.current !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(frame.current);
    }
    frame.current = null;
    if (pendingSize.current !== null) {
      setSize(pendingSize.current);
      pendingSize.current = null;
    }
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
  }, []);

  useEffect(() => {
    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, [handleMouseMove, handleMouseUp]);

  return {
    size,
    setSize,
    handleDragStart,
    isDragging: dragging.current,
  };
}
