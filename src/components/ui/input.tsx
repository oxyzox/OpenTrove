import * as React from "react"
import { cn } from "@/lib/cn"

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type = "text", ...props }, ref) => (
    <input
      ref={ref}
      type={type}
      className={cn(
        "ghost-ring flex h-9 w-full rounded-[6px] bg-card px-3 py-1.5 text-[14px] text-ink placeholder:text-ink-subtle transition-shadow duration-150",
        "hover:ghost-ring-strong",
        "focus:outline-none focus:ring-2 focus:ring-ink/80",
        "disabled:cursor-not-allowed disabled:bg-subtle disabled:text-ink-muted",
        "aria-[invalid=true]:ring-1 aria-[invalid=true]:ring-danger user-invalid:ring-1 user-invalid:ring-danger",
        className,
      )}
      {...props}
    />
  ),
)
Input.displayName = "Input"
