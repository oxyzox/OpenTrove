import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/cn"

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-[6px] text-[14px] font-normal leading-none transition-[background-color,color,box-shadow,opacity] duration-150 select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:pointer-events-none disabled:opacity-40",
  {
    variants: {
      variant: {
        // Filled Black Button (#171717 light / #ededed dark) — primary action
        primary: "bg-inverted text-inverted-fg hover:opacity-85",
        // Ghost Outline Button — hairline ring, never competes with primary
        secondary:
          "ghost-ring bg-card text-ink-secondary hover:ghost-ring-strong hover:text-ink",
        // Compact header pill button
        pill: "rounded-full bg-inverted text-inverted-fg hover:opacity-85",
        // Ghost text link button
        ghost: "bg-transparent text-ink-secondary hover:bg-subtle hover:text-ink",
        // Destructive outline button (never decorative)
        danger:
          "border border-danger/35 bg-danger-bg text-danger hover:border-danger/60 hover:bg-danger/15",
      },
      size: {
        default: "h-9 px-3.5",
        sm: "h-8 px-3 text-[13px]",
        xs: "h-7 px-2.5 text-[12px]",
        pill: "h-8 rounded-full px-3.5 text-[13px]",
        icon: "size-8 p-0",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "default",
    },
  },
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, type = "button", ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  ),
)
Button.displayName = "Button"
