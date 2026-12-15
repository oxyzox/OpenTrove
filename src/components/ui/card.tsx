import * as React from "react"
import { cn } from "@/lib/cn"

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: "default" | "inverted"
}

export function Card({ className, variant = "default", ...props }: CardProps) {
  return (
    <div
      className={cn(
        "rounded-[6px]",
        variant === "inverted"
          ? "bg-inverted text-inverted-fg"
          : "card-ring bg-card text-ink",
        className,
      )}
      {...props}
    />
  )
}
