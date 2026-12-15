import { useState, type FormEvent } from "react"
import { AlertTriangle } from "lucide-react"
import { Button } from "./button"
import { Input } from "./input"
import { Label } from "./label"
import { Modal } from "./modal"

export function ConfirmDestructiveDialog({
  open,
  onClose,
  title,
  description,
  expectedText,
  confirmLabel,
  onConfirm,
}: {
  open: boolean
  onClose: () => void
  title: string
  description: string
  expectedText: string
  confirmLabel: string
  onConfirm: () => Promise<void> | void
}) {
  const [typed, setTyped] = useState("")
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const matches = typed.trim() === expectedText

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!matches || pending) return
    setPending(true)
    setError(null)
    try {
      await onConfirm()
      setTyped("")
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Operation failed.")
    } finally {
      setPending(false)
    }
  }

  function handleClose() {
    if (pending) return
    setTyped("")
    setError(null)
    onClose()
  }

  return (
    <Modal
      open={open}
      onClose={handleClose}
      eyebrow="DESTRUCTIVE ACTION"
      title={title}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex items-start gap-3 rounded-[6px] border border-danger/30 bg-danger-bg p-3 text-[13px] leading-[1.5] text-danger">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" strokeWidth={1.6} aria-hidden="true" />
          <p>{description}</p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="destructive-confirm">
            Type <span className="text-ink">{expectedText}</span> to confirm
          </Label>
          <Input
            id="destructive-confirm"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder={expectedText}
            autoComplete="off"
            spellCheck={false}
            className="font-mono text-[13px]"
          />
        </div>

        {error && (
          <p role="alert" className="font-mono text-[12px] text-danger">
            {error}
          </p>
        )}

        <div className="flex items-center justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={handleClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" variant="danger" disabled={!matches || pending}>
            {pending ? "Executing…" : confirmLabel}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
