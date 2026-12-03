import * as React from "react"

import { cn } from "@/lib/utils"

interface ResizeHandleProps {
  /** Axis of pointer movement: "x" for a vertical bar (width), "y" for a horizontal bar (height). */
  axis: "x" | "y"
  /** Called with the pointer delta (px) since the last move event or keyboard step. */
  onDelta: (delta: number) => void
  className?: string
  /** Accessible name for assistive technology. */
  label?: string
  /** Optional ARIA value metadata for layouts that can express splitter position. */
  valueNow?: number
  valueMin?: number
  valueMax?: number
  valueText?: string
}

/**
 * A thin draggable splitter. Uses window-level pointer listeners so the drag
 * keeps tracking even when the cursor leaves the 1px hit area.
 */
export function ResizeHandle({
  axis,
  onDelta,
  className,
  label = "Resize panel",
  valueNow,
  valueMin,
  valueMax,
  valueText,
}: ResizeHandleProps) {
  const last = React.useRef(0)

  const onPointerDown = (e: React.PointerEvent) => {
    e.preventDefault()
    last.current = axis === "x" ? e.clientX : e.clientY

    const move = (ev: PointerEvent) => {
      const cur = axis === "x" ? ev.clientX : ev.clientY
      onDelta(cur - last.current)
      last.current = cur
    }
    const up = () => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
      document.body.style.cursor = ""
      document.body.style.userSelect = ""
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
    document.body.style.cursor = axis === "x" ? "col-resize" : "row-resize"
    document.body.style.userSelect = "none"
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 48 : 16
    const keyDelta =
      axis === "x"
        ? e.key === "ArrowRight"
          ? step
          : e.key === "ArrowLeft"
            ? -step
            : 0
        : e.key === "ArrowDown"
          ? step
          : e.key === "ArrowUp"
            ? -step
            : 0
    if (keyDelta !== 0) {
      e.preventDefault()
      onDelta(keyDelta)
    }
  }

  const valueProps =
    valueNow !== undefined
      ? {
          "aria-valuenow": valueNow,
          "aria-valuemin": valueMin ?? 0,
          "aria-valuemax": valueMax ?? 100,
          ...(valueText ? { "aria-valuetext": valueText } : {}),
        }
      : {}

  return (
    <div
      data-slot="resize-handle"
      data-axis={axis}
      role="separator"
      tabIndex={0}
      aria-orientation={axis === "x" ? "vertical" : "horizontal"}
      aria-label={label}
      {...valueProps}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      className={cn(
        "group relative z-10 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background",
        axis === "x" ? "w-1 cursor-col-resize" : "h-1 cursor-row-resize",
        className
      )}
    >
      <div
        data-slot="resize-handle-hit-area"
        data-axis={axis}
        aria-hidden="true"
        className={cn(
          "absolute",
          axis === "x" ? "-inset-x-1 inset-y-0" : "inset-x-0 -inset-y-1"
        )}
      />
      <div
        data-slot="resize-handle-visual"
        aria-hidden="true"
        className={cn(
          "absolute bg-border transition-colors group-hover:bg-primary group-focus-visible:bg-primary",
          axis === "x"
            ? "inset-y-0 start-0 w-px group-hover:w-0.5 group-focus-visible:w-0.5"
            : "inset-x-0 top-0 h-px group-hover:h-0.5 group-focus-visible:h-0.5"
        )}
      />
    </div>
  )
}
