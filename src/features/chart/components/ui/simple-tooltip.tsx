"use client"

import * as React from "react"

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"

/** Shared tooltip API for terminal components. */
export function SimpleTooltip({
  content,
  side = "top",
  children,
  open,
  disabled = false,
}: {
  content: React.ReactNode
  side?: "top" | "right" | "bottom" | "left"
  children: React.ReactNode
  /** Force tooltip closed (e.g. while a nested popover is open). */
  open?: boolean
  disabled?: boolean
}) {
  if (disabled) return children

  return (
    <Tooltip {...(open !== undefined ? { open } : {})}>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={side}>{content}</TooltipContent>
    </Tooltip>
  )
}
