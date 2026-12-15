import { Fragment, useEffect, useMemo, useState } from "react"
import {
  ChevronDown,
  Copy,
  Plus,
  RefreshCw,
  Search,
  Square,
  TerminalSquare,
} from "lucide-react"
import { useNavigate } from "react-router-dom"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { api } from "@/lib/api"
import { cn } from "@/lib/cn"
import { formatDurationMs, formatRelativeTime } from "@/lib/format"
import type { ActivitySession, Connection } from "@/types"

const STATE_TABS = ["all", "active", "idle in transaction", "idle"] as const

export function ActivityPage({
  connection,
  onOpenNewConnection,
}: {
  connection: Connection | null
  onOpenNewConnection: () => void
}) {
  const navigate = useNavigate()
  const [sessions, setSessions] = useState<ActivitySession[]>([])
  const [loading, setLoading] = useState(Boolean(connection))
  const [error, setError] = useState<string | null>(null)
  const [stateFilter, setStateFilter] = useState<(typeof STATE_TABS)[number]>("all")
  const [search, setSearch] = useState("")
  const [expandedPid, setExpandedPid] = useState<number | null>(null)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!connection) {
      setSessions([])
      setLoading(false)
      return
    }
    let active = true
    setLoading(true)
    setError(null)
    api.db
      .activity(connection.id)
      .then((res) => {
        if (!active) return
        setSessions(res.sessions)
        setLoading(false)
      })
      .catch((err: unknown) => {
        if (!active) return
        setError(err instanceof Error ? err.message : "Failed to read pg_stat_activity.")
        setLoading(false)
      })
    return () => {
      active = false
    }
  }, [connection, tick])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return sessions.filter((s) => {
      if (stateFilter !== "all" && s.state !== stateFilter) return false
      if (!q) return true
      return (
        s.query.toLowerCase().includes(q) ||
        s.username.toLowerCase().includes(q) ||
        String(s.pid).includes(q)
      )
    })
  }, [sessions, stateFilter, search])

  if (!connection) {
    return (
      <Card className="mx-auto max-w-[540px] p-6">
        <p className="eyebrow text-ink-muted">NO ACTIVE CONNECTION</p>
        <h1 className="mt-2 text-[24px] font-[450] tracking-[-0.04em] text-ink">
          Connect a database to monitor activity
        </h1>
        <Button variant="primary" size="sm" className="mt-5" onClick={onOpenNewConnection}>
          <Plus className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
          <span>Add PostgreSQL connection</span>
        </Button>
      </Card>
    )
  }

  async function handleCancel(pid: number) {
    if (!connection) return
    try {
      const res = await api.db.cancelPid(connection.id, pid)
      if (res.cancelled) {
        toast.success(`Sent cancel signal to PID ${pid}`)
        setTick((t) => t + 1)
      } else {
        toast.info(`PID ${pid} is no longer running`)
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to cancel query")
    }
  }

  const activeCount = sessions.filter((s) => s.state === "active").length
  const idleTxCount = sessions.filter((s) => s.state === "idle in transaction").length
  const idleCount = sessions.filter((s) => s.state === "idle").length

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow text-ink-muted">
            PG_STAT_ACTIVITY · {connection.database}
          </p>
          <h1 className="mt-1.5 text-[30px] font-[450] leading-[1.1] tracking-[-1.5px] text-ink">
            Active Connections
          </h1>
        </div>

        <Button
          variant="secondary"
          size="sm"
          onClick={() => setTick((t) => t + 1)}
          disabled={loading}
        >
          <RefreshCw
            className={`size-3.5 ${loading ? "animate-spin" : ""}`}
            strokeWidth={1.6}
          />
          <span>Refresh</span>
        </Button>
      </div>

      {/* State counts */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="p-4">
          <p className="eyebrow text-ink-muted">ACTIVE QUERIES</p>
          <p className="mt-2 text-[28px] font-[450] tracking-[-0.04em] text-terminal-green tabular-nums">
            {activeCount}
          </p>
        </Card>
        <Card className="p-4">
          <p className="eyebrow text-ink-muted">IDLE IN TRANSACTION</p>
          <p className="mt-2 text-[28px] font-[450] tracking-[-0.04em] text-ink tabular-nums">
            {idleTxCount}
          </p>
        </Card>
        <Card className="p-4">
          <p className="eyebrow text-ink-muted">IDLE SESSIONS</p>
          <p className="mt-2 text-[28px] font-[450] tracking-[-0.04em] text-ink-secondary tabular-nums">
            {idleCount}
          </p>
        </Card>
      </div>

      {/* Filter & Sessions Table */}
      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-hairline px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            {STATE_TABS.map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setStateFilter(tab)}
                aria-pressed={stateFilter === tab}
                className={cn(
                  "rounded-full px-3 py-1 font-mono text-[11px] uppercase tracking-[0.06em] transition-colors",
                  stateFilter === tab
                    ? "bg-inverted text-inverted-fg"
                    : "ghost-ring bg-canvas text-ink-muted hover:text-ink",
                )}
              >
                {tab}
              </button>
            ))}
          </div>

          <label className="relative block">
            <span className="sr-only">Search sessions</span>
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-subtle"
              strokeWidth={1.6}
            />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter PID, user, SQL…"
              className="ghost-ring h-8 w-full rounded-[6px] bg-canvas pl-8 pr-2.5 text-[12px] text-ink placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-ink/80 sm:w-[220px]"
            />
          </label>
        </div>

        {error ? (
          <div className="p-6 font-mono text-[12px] text-danger">{error}</div>
        ) : loading && sessions.length === 0 ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-10" />
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-left">
              <thead className="bg-canvas">
                <tr>
                  <th scope="col" className="border-b border-hairline px-4 py-2.5 font-mono text-[11px] uppercase tracking-[0.06em] text-ink-muted">
                    PID / Role
                  </th>
                  <th scope="col" className="border-b border-hairline px-3 py-2.5 font-mono text-[11px] uppercase tracking-[0.06em] text-ink-muted">
                    Query
                  </th>
                  <th scope="col" className="border-b border-hairline px-3 py-2.5 font-mono text-[11px] uppercase tracking-[0.06em] text-ink-muted">
                    State
                  </th>
                  <th scope="col" className="border-b border-hairline px-3 py-2.5 text-right font-mono text-[11px] uppercase tracking-[0.06em] text-ink-muted">
                    Duration
                  </th>
                  <th scope="col" className="border-b border-hairline px-4 py-2.5 text-right font-mono text-[11px] uppercase tracking-[0.06em] text-ink-muted">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((s) => {
                  const open = expandedPid === s.pid
                  return (
                    <Fragment key={s.pid}>
                      <tr className="hover:bg-subtle/60">
                        <td className="border-b border-hairline px-4 py-3 align-top font-mono text-[12px]">
                          <p className="text-ink tabular-nums">{s.pid}</p>
                          <p className="text-[11px] text-ink-muted">{s.username}</p>
                        </td>
                        <td className="max-w-[440px] border-b border-hairline px-3 py-3 align-top">
                          <button
                            type="button"
                            onClick={() => setExpandedPid(open ? null : s.pid)}
                            className="block w-full text-left"
                          >
                            <p className="truncate font-mono text-[12px] text-ink">
                              {s.query || "—"}
                            </p>
                            <p className="mt-1 font-mono text-[11px] text-ink-muted">
                              {s.applicationName || "client"} · started{" "}
                              {formatRelativeTime(s.startedAt)}
                              {s.waitEvent ? ` · wait: ${s.waitEvent}` : ""}
                            </p>
                          </button>
                        </td>
                        <td className="border-b border-hairline px-3 py-3 align-top">
                          <Badge
                            variant={
                              s.state === "active"
                                ? "green"
                                : s.state === "idle in transaction"
                                  ? "danger"
                                  : "neutral"
                            }
                          >
                            {s.state}
                          </Badge>
                        </td>
                        <td className="border-b border-hairline px-3 py-3 text-right align-top font-mono text-[12px] text-ink-secondary tabular-nums">
                          {formatDurationMs(s.durationMs)}
                        </td>
                        <td className="border-b border-hairline px-4 py-3 text-right align-top">
                          <div className="inline-flex items-center gap-1">
                            {!connection.readOnly && s.state === "active" && (
                              <Button
                                variant="danger"
                                size="xs"
                                onClick={() => void handleCancel(s.pid)}
                                title="Cancel query (pg_cancel_backend)"
                              >
                                <Square className="size-3" />
                                <span>Cancel</span>
                              </Button>
                            )}
                            <button
                              type="button"
                              onClick={() => setExpandedPid(open ? null : s.pid)}
                              aria-label="Inspect query"
                              className="flex size-7 items-center justify-center rounded-[4px] text-ink-muted hover:bg-subtle hover:text-ink"
                            >
                              <ChevronDown
                                className={cn(
                                  "size-4 transition-transform",
                                  open && "rotate-180",
                                )}
                              />
                            </button>
                          </div>
                        </td>
                      </tr>

                      {open && (
                        <tr>
                          <td colSpan={5} className="border-b border-hairline bg-canvas px-4 py-3.5">
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                              <pre className="flex-1 overflow-x-auto rounded-[6px] border border-hairline bg-card p-3 font-mono text-[12px] leading-[1.55] text-ink">
                                <code>{s.query || "(no query text)"}</code>
                              </pre>
                              <div className="flex shrink-0 gap-2 sm:flex-col">
                                <Button
                                  variant="secondary"
                                  size="xs"
                                  onClick={() => {
                                    void navigator.clipboard.writeText(s.query)
                                    toast.success("SQL copied")
                                  }}
                                >
                                  <Copy className="size-3" />
                                  <span>Copy SQL</span>
                                </Button>
                                <Button
                                  variant="secondary"
                                  size="xs"
                                  onClick={() =>
                                    navigate(`/sql?sql=${encodeURIComponent(s.query)}`)
                                  }
                                >
                                  <TerminalSquare className="size-3" />
                                  <span>Open in editor</span>
                                </Button>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  )
                })}

                {filtered.length === 0 && (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-4 py-12 text-center font-mono text-[12px] text-ink-muted"
                    >
                      No other sessions active on {connection.database}.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}
