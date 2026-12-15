import { cn } from "@/lib/cn"

/**
 * Original OpenTrove hexagonal vault/trove geometric brand mark.
 */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn("inline-block size-4 shrink-0 text-brand-mark", className)}
    >
      <path
        d="M12 2.5L20.25 7.25V16.75L12 21.5L3.75 16.75V7.25L12 2.5Z"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
      <path
        d="M4.2 7.6L12 12L19.8 7.6"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M12 12V21"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <path d="M12 6.2L14.7 7.8L12 9.4L9.3 7.8L12 6.2Z" fill="currentColor" />
    </svg>
  )
}
