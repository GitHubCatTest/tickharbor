import {
  useEffect,
  useRef,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { cn } from "@/lib/utils";
import { WORKSPACE_RESIZE_KEYBOARD_STEP } from "./workspace-layout";

interface WorkspaceGridSeparatorProps {
  orientation: "vertical" | "horizontal";
  index: number;
  ratios: readonly number[];
  gridColumn: string;
  gridRow: string;
  label: string;
  valueText: string;
  separatorSizePx: number;
  onDragResize: (
    separatorIndex: number,
    startRatios: readonly number[],
    delta: number,
  ) => void;
  onKeyboardResize: (separatorIndex: number, delta: number) => void;
  /** Reset this separator's track axis to evenly sized tracks. */
  onReset?: () => void;
}

interface DragState {
  pointerId: number;
  separatorIndex: number;
  startPosition: number;
  startRatios: number[];
}

export function WorkspaceGridSeparator({
  orientation,
  index,
  ratios,
  gridColumn,
  gridRow,
  label,
  valueText,
  separatorSizePx,
  onDragResize,
  onKeyboardResize,
  onReset,
}: WorkspaceGridSeparatorProps) {
  const dragRef = useRef<DragState | null>(null);
  const pendingDeltaRef = useRef<number | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const onDragResizeRef = useRef(onDragResize);
  const isVertical = orientation === "vertical";

  useEffect(() => {
    onDragResizeRef.current = onDragResize;
  }, [onDragResize]);

  useEffect(
    () => () => {
      if (animationFrameRef.current !== null) {
        window.cancelAnimationFrame(animationFrameRef.current);
      }
    },
    [],
  );

  const flushPendingResize = () => {
    const drag = dragRef.current;
    const delta = pendingDeltaRef.current;
    pendingDeltaRef.current = null;
    if (!drag || delta === null) return;
    onDragResizeRef.current(drag.separatorIndex, drag.startRatios, delta);
  };

  const scheduleFlush = () => {
    if (animationFrameRef.current !== null) return;
    animationFrameRef.current = window.requestAnimationFrame(() => {
      animationFrameRef.current = null;
      flushPendingResize();
    });
  };

  const finishDrag = (pointerId: number) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== pointerId) return;
    if (animationFrameRef.current !== null) {
      window.cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }
    flushPendingResize();
    dragRef.current = null;
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!event.isPrimary || event.button !== 0) return;
    event.currentTarget.focus({ preventScroll: true });
    event.preventDefault();
    dragRef.current = {
      pointerId: event.pointerId,
      separatorIndex: index,
      startPosition: isVertical ? event.clientX : event.clientY,
      startRatios: [...ratios],
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {}
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const gridElement = event.currentTarget.parentElement;
    if (!gridElement) return;

    const containerSize = isVertical
      ? gridElement.clientWidth
      : gridElement.clientHeight;
    const separatorSpace = Math.max(0, ratios.length - 1) * separatorSizePx;
    const availableSize = Math.max(1, containerSize - separatorSpace - 2);
    const position = isVertical ? event.clientX : event.clientY;
    pendingDeltaRef.current = (position - drag.startPosition) / availableSize;
    scheduleFlush();
  };

  const handlePointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    finishDrag(event.pointerId);
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {}
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const negativeKey = isVertical ? "ArrowLeft" : "ArrowUp";
    const positiveKey = isVertical ? "ArrowRight" : "ArrowDown";
    let direction = 0;
    if (event.key === negativeKey) direction = -1;
    if (event.key === positiveKey) direction = 1;
    if (direction === 0) return;

    event.preventDefault();
    const step = WORKSPACE_RESIZE_KEYBOARD_STEP * (event.shiftKey ? 2 : 1);
    onKeyboardResize(index, direction * step);
  };

  return (
    <div
      role="separator"
      aria-orientation={orientation}
      aria-label={label}
      aria-valuenow={Math.round((ratios[index] ?? 0) * 100)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuetext={valueText}
      tabIndex={0}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      onLostPointerCapture={(event) => finishDrag(event.pointerId)}
      onDoubleClick={() => onReset?.()}
      onKeyDown={handleKeyDown}
      className={cn(
        "group z-20 flex touch-none items-center justify-center bg-transparent outline-none transition-colors select-none hover:bg-primary/10 focus-visible:bg-primary/15 focus-visible:ring-2 focus-visible:ring-ring active:bg-primary/15",
        isVertical ? "cursor-col-resize" : "cursor-row-resize",
      )}
      style={{ gridColumn, gridRow }}
    >
      <span
        data-slot="workspace-grid-separator-visual"
        aria-hidden="true"
        className={cn(
          "pointer-events-none rounded-full bg-border transition-colors group-hover:bg-primary/60 group-focus-visible:bg-primary group-active:bg-primary",
          isVertical ? "h-full w-px" : "h-px w-full",
        )}
      />
    </div>
  );
}
