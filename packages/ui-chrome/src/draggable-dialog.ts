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

type Offset = { x: number; y: number };

function keepInViewport(desired: Offset, origin: DOMRect, current: Offset): Offset {
  const bound = (next: number, start: number, length: number, viewport: number) => {
    const margin = Math.min(8, Math.max(0, (viewport - length) / 2));
    const min = margin - start;
    const max = Math.max(min, viewport - margin - start - length);
    return Math.max(min, Math.min(max, next));
  };
  return {
    x: bound(desired.x, origin.left - current.x, origin.width, window.innerWidth),
    y: bound(desired.y, origin.top - current.y, origin.height, window.innerHeight),
  };
}

/**
 * Shared draggable modal hook for all Avalon popup dialogs.
 * Lets the user drag any dialog by its header so they can inspect live chart
 * changes behind it without closing/reopening.
 */
export function useDraggableDialog(open: boolean): DraggableDialogState {
  const [offset, setOffset] = useState<Offset>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const offsetRef = useRef(offset);
  const dialogRef = useRef<HTMLElement | null>(null);
  const stopDragRef = useRef<(() => void) | null>(null);
  offsetRef.current = offset;

  useEffect(() => {
    if (!open) {
      dialogRef.current = null;
      setOffset({ x: 0, y: 0 });
      setDragging(false);
      return;
    }

    const onResize = () => {
      const dialog = dialogRef.current;
      if (!dialog?.isConnected) return;
      stopDragRef.current?.();
      const current = offsetRef.current;
      setOffset(keepInViewport(current, dialog.getBoundingClientRect(), current));
    };
    window.addEventListener("resize", onResize);
    return () => {
      stopDragRef.current?.();
      window.removeEventListener("resize", onResize);
    };
  }, [open]);

  const resetPosition = useCallback(() => {
    setOffset({ x: 0, y: 0 });
  }, []);

  const onPointerDown = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest(INTERACTIVE_SELECTOR)) return;

    const dialog = e.currentTarget.closest<HTMLElement>('[role="dialog"], [role="alertdialog"]');
    if (!dialog) return;

    e.preventDefault();
    stopDragRef.current?.();
    dialogRef.current = dialog;
    const origin = dialog.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const base = offsetRef.current;
    setDragging(true);

    const onMove = (moveEvent: PointerEvent) => {
      setOffset(keepInViewport({
        x: base.x + moveEvent.clientX - startX,
        y: base.y + moveEvent.clientY - startY,
      }, origin, base));
    };

    const onUp = () => {
      setDragging(false);
      stopDragRef.current = null;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };

    stopDragRef.current = onUp;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }, []);

  return {
    dialogStyle:
      offset.x === 0 && offset.y === 0
        ? {}
        : { transform: `translate3d(${offset.x}px, ${offset.y}px, 0)` },
    dragHandleProps: {
      onPointerDown,
      style: { cursor: dragging ? "grabbing" : "grab", userSelect: "none" },
    },
    dragging,
    resetPosition,
  };
}
