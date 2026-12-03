import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";

export interface DraggableDialogState {
  /** Apply to the dialog container style to shift it smoothly via GPU transform. */
  dialogStyle: CSSProperties;
  /** Attach to the dialog header bar so dragging the title bar moves the modal. */
  dragHandleProps: {
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => void;
    style: CSSProperties;
  };
  /** True while the user is actively dragging the dialog. */
  dragging: boolean;
  /** Reset offset back to centered. */
  resetPosition: () => void;
}

const INTERACTIVE_SELECTOR = "button, input, select, textarea, a, [role='button'], [data-no-drag='true']";

/**
 * Shared draggable modal hook for all Allegedly popup dialogs.
 * Lets the user drag any dialog by its header so they can inspect live chart
 * changes behind it without closing/reopening.
 */
export function useDraggableDialog(open: boolean): DraggableDialogState {
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const offsetRef = useRef(offset);
  offsetRef.current = offset;

  useEffect(() => {
    if (!open) {
      setOffset({ x: 0, y: 0 });
      setDragging(false);
    }
  }, [open]);

  const resetPosition = useCallback(() => {
    setOffset({ x: 0, y: 0 });
  }, []);

  const onPointerDown = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest(INTERACTIVE_SELECTOR)) return;

    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const baseX = offsetRef.current.x;
    const baseY = offsetRef.current.y;
    setDragging(true);

    const onMove = (moveEvent: PointerEvent) => {
      const vw = typeof window !== "undefined" ? window.innerWidth : 1440;
      const vh = typeof window !== "undefined" ? window.innerHeight : 900;
      const maxX = Math.max(240, Math.floor(vw * 0.65));
      const maxY = Math.max(180, Math.floor(vh * 0.65));
      const nextX = Math.max(-maxX, Math.min(maxX, baseX + (moveEvent.clientX - startX)));
      const nextY = Math.max(-maxY, Math.min(maxY, baseY + (moveEvent.clientY - startY)));
      setOffset({ x: nextX, y: nextY });
    };

    const onUp = () => {
      setDragging(false);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }, []);

  return {
    dialogStyle:
      offset.x === 0 && offset.y === 0
        ? {}
        : { transform: `translate3d(${Math.round(offset.x)}px, ${Math.round(offset.y)}px, 0)` },
    dragHandleProps: {
      onPointerDown,
      style: { cursor: dragging ? "grabbing" : "grab", userSelect: "none" },
    },
    dragging,
    resetPosition,
  };
}
