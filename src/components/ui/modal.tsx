import { useEffect, useRef, type ReactNode } from "react"
import { X } from "lucide-react"
import { cn } from "@/lib/cn"

export function Modal({
  open,
  onClose,
  title,
  eyebrow,
  children,
  className,
}: {
  open: boolean
  onClose: () => void
  title: string
  eyebrow?: string
  children: ReactNode
  className?: string
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) {
      dialog.showModal()
    } else if (!open && dialog.open) {
      dialog.close()
    }
  }, [open])

  if (!open) return null

  return (
    <dialog
      ref={dialogRef}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose()
      }}
      className={cn(
        "card-ring m-auto w-[calc(100%-32px)] max-w-[520px] rounded-[6px] bg-card p-0 text-ink",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-4 border-b border-hairline px-5 py-4">
        <div>
          {eyebrow && <p className="eyebrow text-ink-muted">{eyebrow}</p>}
          <h2 className="mt-0.5 text-[18px] font-[450] tracking-[-0.02em] text-ink">
            {title}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close dialog"
          className="flex size-7 items-center justify-center rounded-[6px] text-ink-muted transition-colors hover:bg-subtle hover:text-ink"
        >
          <X className="size-4" strokeWidth={1.6} aria-hidden="true" />
        </button>
      </div>
      <div className="p-5">{children}</div>
    </dialog>
  )
}
