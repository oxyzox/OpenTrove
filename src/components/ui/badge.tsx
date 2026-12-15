import type { ReactNode } from "react"
import { cn } from "@/lib/cn"

export type BadgeVariant = "neutral" | "green" | "danger" | "inverted"

const variants: Record<BadgeVariant, string> = {
  neutral: "ghost-ring bg-canvas text-ink-secondary",
  green: "border border-terminal-green/25 bg-terminal-green-bg text-terminal-green",
  danger: "border border-danger/30 bg-danger-bg text-danger",
  inverted: "bg-inverted text-inverted-fg",
}

export function Badge({
  children,
  variant = "neutral",
  className,
}: {
  children: ReactNode
  variant?: BadgeVariant
  className?: string
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-mono text-[11px] font-normal uppercase tracking-[0.071em] leading-[1.4]",
        variants[variant],
        className,
      )}
    >
      {children}
    </span>
  )
}
