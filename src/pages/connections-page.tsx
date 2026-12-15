import { useState } from "react"
import { Check, Pencil, PlugZap, Plus, Shield, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { ConfirmDestructiveDialog } from "@/components/ui/confirm-destructive-dialog"
import { api } from "@/lib/api"
import { formatRelativeTime } from "@/lib/format"
import type { Connection } from "@/types"

export function ConnectionsPage({
  connections,
  activeConnectionId,
  onSelectConnection,
  onOpenNew,
  onEdit,
  onDeleted,
  onUpdated,
}: {
  connections: Connection[]
  activeConnectionId: string | null
  onSelectConnection: (id: string) => void
  onOpenNew: () => void
  onEdit: (conn: Connection) => void
  onDeleted: (id: string) => void
  onUpdated: (conn: Connection) => void
}) {
  const [removing, setRemoving] = useState<Connection | null>(null)
  const [togglingId, setTogglingId] = useState<string | null>(null)
  const [testingId, setTestingId] = useState<string | null>(null)
  const [testResults, setTestResults] = useState<
    Record<string, { ok: boolean; text: string }>
  >({})

  async function handleTestSaved(conn: Connection) {
    setTestingId(conn.id)
    try {
      const res = await api.connections.testSaved(conn.id)
      const text = `✓ ${res.version} · ${res.latencyMs}ms`
      setTestResults((prev) => ({ ...prev, [conn.id]: { ok: true, text } }))
      toast.success(`${conn.name}: ${text}`)
    } catch (err) {
      const text = err instanceof Error ? err.message : "Connection failed."
      setTestResults((prev) => ({ ...prev, [conn.id]: { ok: false, text } }))
      toast.error(`${conn.name} unreachable`)
    } finally {
      setTestingId(null)
    }
  }

  async function toggleReadOnly(conn: Connection) {
    setTogglingId(conn.id)
    try {
      const res = await api.connections.update(conn.id, { readOnly: !conn.readOnly })
      onUpdated(res.connection)
      toast.success(
        res.connection.readOnly
          ? `${conn.name} set to read-only`
          : `${conn.name} set to read / write`,
      )
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update mode")
    } finally {
      setTogglingId(null)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow text-ink-muted">ENCRYPTED IN LOCAL SQLITE</p>
          <h1 className="mt-1.5 text-[30px] font-[450] leading-[1.1] tracking-[-1.5px] text-ink">
            PostgreSQL Connections
          </h1>
        </div>
        <Button variant="primary" size="sm" onClick={onOpenNew}>
          <Plus className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
          <span>Add connection</span>
        </Button>
      </div>

      {connections.length === 0 ? (
        <Card className="p-8 text-center">
          <p className="text-[15px] text-ink">No saved PostgreSQL connections</p>
          <p className="mt-1.5 text-[13px] text-ink-muted">
            Add one or more PostgreSQL URLs to switch seamlessly across local, staging, and
            production clusters.
          </p>
          <Button variant="primary" size="sm" className="mt-5" onClick={onOpenNew}>
            <Plus className="size-3.5" strokeWidth={1.6} />
            <span>Add first connection</span>
          </Button>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {connections.map((conn) => {
            const isActive = conn.id === activeConnectionId
            return (
              <Card key={conn.id} className="flex flex-col justify-between p-5">
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className="text-[17px] font-medium tracking-[-0.02em] text-ink">
                          {conn.name}
                        </h2>
                        {isActive && <Badge variant="green">Active</Badge>}
                      </div>
                      <p className="mt-1 font-mono text-[12px] text-ink-muted">
                        {conn.username}@{conn.host}:{conn.port}/{conn.database}
                      </p>
                    </div>
                    <Badge variant="neutral">SSL: {conn.sslMode}</Badge>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center gap-2 font-mono text-[11px] text-ink-muted">
                    <span className="inline-flex items-center gap-1">
                      <Shield className="size-3" strokeWidth={1.6} />
                      {conn.readOnly ? "READ-ONLY" : "READ / WRITE"}
                    </span>
                    <span>·</span>
                    <span>UPDATED {formatRelativeTime(conn.updatedAt).toUpperCase()}</span>
                  </div>

                  {testResults[conn.id] && (
                    <div
                      className={`mt-3 rounded-[6px] border px-2.5 py-2 font-mono text-[11px] leading-[1.5] ${
                        testResults[conn.id].ok
                          ? "border-terminal-green/30 bg-terminal-green-bg text-terminal-green"
                          : "border-danger/30 bg-danger-bg text-danger"
                      }`}
                    >
                      {testResults[conn.id].text}
                    </div>
                  )}
                </div>

                <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-4">
                  <div className="flex flex-wrap items-center gap-2">
                    {!isActive && (
                      <Button
                        variant="primary"
                        size="xs"
                        onClick={() => onSelectConnection(conn.id)}
                      >
                        <Check className="size-3" />
                        <span>Select</span>
                      </Button>
                    )}
                    <Button
                      variant="secondary"
                      size="xs"
                      disabled={testingId === conn.id}
                      onClick={() => void handleTestSaved(conn)}
                    >
                      <PlugZap className="size-3" strokeWidth={1.6} />
                      <span>{testingId === conn.id ? "Testing…" : "Test"}</span>
                    </Button>
                    <Button
                      variant="secondary"
                      size="xs"
                      disabled={togglingId === conn.id}
                      onClick={() => void toggleReadOnly(conn)}
                    >
                      {conn.readOnly ? "Enable writes" : "Read-only"}
                    </Button>
                  </div>

                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => onEdit(conn)}
                      aria-label={`Edit ${conn.name}`}
                    >
                      <Pencil className="size-3.5" strokeWidth={1.6} />
                    </Button>
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => setRemoving(conn)}
                      aria-label={`Remove ${conn.name}`}
                      className="text-danger hover:bg-danger-bg hover:text-danger"
                    >
                      <Trash2 className="size-3.5" strokeWidth={1.6} />
                    </Button>
                  </div>
                </div>
              </Card>
            )
          })}
        </div>
      )}

      {removing && (
        <ConfirmDestructiveDialog
          open={Boolean(removing)}
          onClose={() => setRemoving(null)}
          title={`Remove connection "${removing.name}"`}
          description="Removes this saved connection, its encrypted URL, query history, and storage snapshots from OpenTrove. Your PostgreSQL database itself is untouched."
          expectedText={removing.name}
          confirmLabel="Remove connection"
          onConfirm={async () => {
            await api.connections.remove(removing.id)
            toast.success(`Removed ${removing.name}`)
            onDeleted(removing.id)
            setRemoving(null)
          }}
        />
      )}
    </div>
  )
}
