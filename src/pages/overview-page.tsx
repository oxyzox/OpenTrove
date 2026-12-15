import { useEffect, useState } from "react"
import {
  Activity,
  ArrowUpRight,
  Check,
  Copy,
  Database,
  Gauge,
  HardDrive,
  Layers,
  Pencil,
  Plus,
  Puzzle,
  RefreshCw,
  TerminalSquare,
  Timer,
} from "lucide-react"
import { Link, useNavigate } from "react-router-dom"
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { BrandMark } from "@/components/ui/brand-mark"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { api } from "@/lib/api"
import { formatBytes, formatCount, formatPercent, formatUptime } from "@/lib/format"
import { useTheme } from "@/lib/theme"
import type { Connection, OverviewResponse } from "@/types"

function StorageTooltip({
  active,
  payload,
}: {
  active?: boolean
  payload?: Array<{ payload: { label: string; bytes: number } }>
}) {
  if (!active || !payload?.length) return null
  const pt = payload[0].payload
  return (
    <div className="card-ring rounded-[6px] bg-card px-3 py-2 font-mono text-[12px]">
      <p className="text-[11px] text-ink-muted">{pt.label}</p>
      <p className="mt-0.5 text-ink tabular-nums">{formatBytes(pt.bytes)}</p>
    </div>
  )
}

export function OverviewPage({
  connection,
  onOpenNewConnection,
  onEditConnection,
}: {
  connection: Connection | null
  onOpenNewConnection: () => void
  onEditConnection: (conn: Connection) => void
}) {
  const navigate = useNavigate()
  const { theme } = useTheme()
  const [data, setData] = useState<OverviewResponse | null>(null)
  const [loading, setLoading] = useState(Boolean(connection))
  const [error, setError] = useState<string | null>(null)
  const [refreshTick, setRefreshTick] = useState(0)
  const [copiedHost, setCopiedHost] = useState(false)

  useEffect(() => {
    if (!connection) {
      setData(null)
      setLoading(false)
      setError(null)
      return
    }
    let active = true
    setLoading(true)
    setError(null)
    api.db
      .overview(connection.id)
      .then((res) => {
        if (!active) return
        setData(res)
        setLoading(false)
      })
      .catch((err: unknown) => {
        if (!active) return
        setError(err instanceof Error ? err.message : "Failed to load database overview.")
        setLoading(false)
      })
    return () => {
      active = false
    }
  }, [connection, refreshTick])

  if (!connection) {
    return (
      <div className="py-10">
        <Card className="mx-auto max-w-[680px] p-8">
          <p className="eyebrow flex items-center gap-2 text-ink">
            <BrandMark className="size-4" />
            NO DATABASE CONNECTED
          </p>
          <h1 className="mt-4 text-[30px] font-[450] leading-[1.1] tracking-[-1.5px] text-ink">
            Connect your first PostgreSQL instance
          </h1>
          <p className="mt-3 text-[15px] leading-[1.5] text-ink-secondary">
            Paste a standard <code className="font-mono text-[13px] text-ink">postgresql://</code>{" "}
            connection URL to inspect database size, browse tables, execute SQL, and monitor live
            sessions. Your connection URL is encrypted on the server and never sent back to the
            browser.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <Button variant="primary" onClick={onOpenNewConnection}>
              <Plus className="size-4" strokeWidth={1.6} aria-hidden="true" />
              <span>Add PostgreSQL connection</span>
            </Button>
          </div>
        </Card>
      </div>
    )
  }

  if (loading && !data) {
    return (
      <div className="space-y-6" aria-busy="true">
        <div className="flex items-end justify-between gap-4">
          <div className="space-y-2">
            <Skeleton className="h-8 w-56" />
            <Skeleton className="h-4 w-80" />
          </div>
          <div className="flex gap-2">
            <Skeleton className="h-8 w-24" />
            <Skeleton className="h-8 w-36" />
          </div>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-[124px]" />
          ))}
        </div>
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <Skeleton className="h-[320px]" />
          <Skeleton className="h-[320px]" />
        </div>
      </div>
    )
  }

  if (error || !data) {
    return (
      <Card className="mx-auto max-w-[640px] p-6">
        <p className="eyebrow text-danger">CONNECTION UNREACHABLE</p>
        <h1 className="mt-2 text-[24px] font-[450] tracking-[-0.04em] text-ink">
          Could not reach {connection.name}
        </h1>
        <p className="mt-2 font-mono text-[12px] leading-[1.6] text-ink-secondary">
          {error ?? "Unknown database error."}
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <Button variant="primary" size="sm" onClick={() => setRefreshTick((t) => t + 1)}>
            <RefreshCw className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
            <span>Retry</span>
          </Button>
          <Button variant="secondary" size="sm" onClick={() => onEditConnection(connection)}>
            Edit connection URL / SSL
          </Button>
          <Button variant="ghost" size="sm" onClick={() => navigate("/connections")}>
            All connections
          </Button>
        </div>
      </Card>
    )
  }

  const { server, stats, transactions, extensions, schemas, largestTables, storageHistory } = data
  const maxTableBytes = largestTables[0]?.totalBytes ?? 1
  const connPct = Math.min(100, Math.round((stats.totalConnections / Math.max(1, stats.maxConnections)) * 100))
  const cachePct = Math.min(100, Math.max(0, stats.cacheHitRatio))
  const hostEndpoint = `${server.host}:${server.port}/${server.database}`

  const strokeColor = theme === "dark" ? "#ededed" : "#171717"
  const gridColor = theme === "dark" ? "#242424" : "#ebebeb"
  const tickColor = theme === "dark" ? "#888888" : "#666666"

  const chartData = storageHistory.map((pt) => {
    const d = new Date(pt.sampledAt)
    return {
      label: d.toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }),
      shortLabel: d.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
      bytes: pt.bytes,
    }
  })

  async function copyHost() {
    try {
      await navigator.clipboard.writeText(hostEndpoint)
      setCopiedHost(true)
      setTimeout(() => setCopiedHost(false), 1400)
      toast.success("Endpoint copied")
    } catch {
      toast.error("Clipboard unavailable")
    }
  }

  return (
    <div className="space-y-6">
      {/* Polished single-row Header — actions stay cleanly side-by-side */}
      <section className="flex flex-col gap-4 border-b border-hairline pb-5 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="truncate text-[28px] font-[450] leading-[1.1] tracking-[-0.04em] text-ink">
              {server.name}
            </h1>
            <Badge variant="green">
              <span>✓</span> Connected
            </Badge>
            <Badge variant="neutral">
              {server.readOnly ? "Read-only" : "Read / Write"}
            </Badge>
            <Badge variant="neutral" className="normal-case tracking-normal">
              <span title={server.fullVersion ?? server.version}>{server.version}</span>
            </Badge>
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono text-[12px] text-ink-muted">
            <button
              type="button"
              onClick={() => void copyHost()}
              title={`Copy ${hostEndpoint}`}
              className="ghost-ring inline-flex max-w-full items-center gap-2 rounded-[6px] bg-card px-2.5 py-1 text-left transition-colors hover:text-ink"
            >
              <span className="truncate">{hostEndpoint}</span>
              {copiedHost ? (
                <Check className="size-3 shrink-0 text-terminal-green" strokeWidth={2} />
              ) : (
                <Copy className="size-3 shrink-0 text-ink-subtle" strokeWidth={1.6} />
              )}
            </button>
            <span className="hidden text-hairline-strong sm:inline">·</span>
            <span className="hidden sm:inline">role: {server.username}</span>
            <span className="hidden text-hairline-strong sm:inline">·</span>
            <span className="hidden sm:inline">ssl: {server.sslMode}</span>
          </div>
        </div>

        {/* Non-wrapping horizontal action bar */}
        <div className="flex shrink-0 items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onEditConnection(connection)}
            title="Edit connection settings"
          >
            <Pencil className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
            <span className="hidden sm:inline">Edit</span>
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setRefreshTick((t) => t + 1)}
            disabled={loading}
          >
            <RefreshCw
              className={`size-3.5 ${loading ? "animate-spin" : ""}`}
              strokeWidth={1.6}
              aria-hidden="true"
            />
            <span>Refresh</span>
          </Button>
          <Button variant="primary" size="sm" onClick={() => navigate("/sql")}>
            <TerminalSquare className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
            <span>SQL Editor</span>
          </Button>
        </div>
      </section>

      {/* 4 Key Metrics */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="flex flex-col justify-between p-4">
          <div className="flex items-center justify-between">
            <p className="eyebrow text-ink-muted">Database Size</p>
            <HardDrive className="size-4 text-ink-subtle" strokeWidth={1.5} aria-hidden="true" />
          </div>
          <p className="mt-3 text-[28px] font-[450] leading-[1.1] tracking-[-0.04em] text-ink tabular-nums">
            {formatBytes(stats.databaseSizeBytes)}
          </p>
          <p className="mt-2 font-mono text-[11px] text-ink-muted">
            {stats.tableCount} user {stats.tableCount === 1 ? "table" : "tables"} ·{" "}
            {schemas.length} {schemas.length === 1 ? "schema" : "schemas"}
          </p>
        </Card>

        <Card className="flex flex-col justify-between p-4">
          <div className="flex items-center justify-between">
            <p className="eyebrow text-ink-muted">Connections</p>
            <Activity className="size-4 text-ink-subtle" strokeWidth={1.5} aria-hidden="true" />
          </div>
          <p className="mt-3 text-[28px] font-[450] leading-[1.1] tracking-[-0.04em] text-ink tabular-nums">
            {stats.totalConnections}
            <span className="text-[15px] text-ink-muted"> / {stats.maxConnections}</span>
          </p>
          <div className="mt-2 space-y-1.5">
            <div className="h-1 w-full overflow-hidden rounded-full bg-subtle">
              <div className="h-full bg-ink" style={{ width: `${Math.max(3, connPct)}%` }} />
            </div>
            <p className="font-mono text-[11px] text-terminal-green">
              {stats.activeConnections} active · {connPct}% pool
            </p>
          </div>
        </Card>

        <Card className="flex flex-col justify-between p-4">
          <div className="flex items-center justify-between">
            <p className="eyebrow text-ink-muted">Cache Hit Ratio</p>
            <Gauge className="size-4 text-ink-subtle" strokeWidth={1.5} aria-hidden="true" />
          </div>
          <p className="mt-3 text-[28px] font-[450] leading-[1.1] tracking-[-0.04em] text-ink tabular-nums">
            {formatPercent(stats.cacheHitRatio)}
          </p>
          <div className="mt-2 space-y-1.5">
            <div className="h-1 w-full overflow-hidden rounded-full bg-subtle">
              <div
                className="h-full bg-terminal-green"
                style={{ width: `${cachePct}%` }}
              />
            </div>
            <p className="font-mono text-[11px] text-ink-muted">
              {stats.cacheHitRatio >= 95 ? "Healthy buffer cache" : "Elevated disk reads"}
            </p>
          </div>
        </Card>

        <Card className="flex flex-col justify-between p-4">
          <div className="flex items-center justify-between">
            <p className="eyebrow text-ink-muted">Uptime</p>
            <Timer className="size-4 text-ink-subtle" strokeWidth={1.5} aria-hidden="true" />
          </div>
          <p className="mt-3 text-[28px] font-[450] leading-[1.1] tracking-[-0.04em] text-ink tabular-nums">
            {formatUptime(stats.uptimeSeconds)}
          </p>
          <p className="mt-2 font-mono text-[11px] text-ink-muted">
            {formatCount(transactions.commits)} commits · {transactions.deadlocks} deadlocks
          </p>
        </Card>
      </section>

      {/* Storage History + Largest Tables */}
      <section className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Card className="flex flex-col p-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="eyebrow text-ink-muted">STORAGE SNAPSHOTS</p>
              <h2 className="mt-1 text-[20px] font-[450] tracking-[-0.03em] text-ink">
                Database size over time
              </h2>
            </div>
            <span className="font-mono text-[11px] text-ink-muted">
              {chartData.length} {chartData.length === 1 ? "SAMPLE" : "SAMPLES"}
            </span>
          </div>

          {chartData.length < 2 ? (
            <div className="mt-5 flex h-[230px] flex-col items-center justify-center rounded-[6px] border border-dashed border-hairline bg-canvas px-6 text-center">
              <Database className="size-5 text-ink-subtle" strokeWidth={1.5} aria-hidden="true" />
              <p className="mt-3 text-[14px] text-ink">Collecting hourly storage snapshots</p>
              <p className="mt-1 max-w-[360px] text-[13px] text-ink-muted">
                Current footprint is{" "}
                <span className="font-mono text-ink">{formatBytes(stats.databaseSizeBytes)}</span>.
                Trend lines appear automatically after the second sample is recorded in SQLite.
              </p>
            </div>
          ) : (
            <div className="mt-5 h-[240px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 8, right: 18, left: -6, bottom: 0 }}>
                  <CartesianGrid stroke={gridColor} strokeDasharray="3 4" vertical={false} />
                  <XAxis
                    dataKey="shortLabel"
                    tickLine={false}
                    axisLine={false}
                    interval="preserveStartEnd"
                    minTickGap={24}
                    tick={{ fill: tickColor, fontSize: 11, fontFamily: "Geist Mono Variable, monospace" }}
                    dy={8}
                  />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    tick={{ fill: tickColor, fontSize: 11, fontFamily: "Geist Mono Variable, monospace" }}
                    tickFormatter={(v: number) => formatBytes(v).replace(" ", "")}
                    width={64}
                  />
                  <Tooltip
                    cursor={{ stroke: tickColor, strokeWidth: 1, strokeDasharray: "3 3" }}
                    content={<StorageTooltip />}
                  />
                  <Area
                    type="monotone"
                    dataKey="bytes"
                    stroke={strokeColor}
                    strokeWidth={1.75}
                    fill={strokeColor}
                    fillOpacity={0.07}
                    isAnimationActive={false}
                    activeDot={{ r: 3.5, fill: strokeColor }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        {/* Largest Tables */}
        <Card className="flex flex-col p-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="eyebrow text-ink-muted">RELATIONS BY FOOTPRINT</p>
              <h2 className="mt-1 text-[20px] font-[450] tracking-[-0.03em] text-ink">
                Largest tables
              </h2>
            </div>
            <Link
              to="/tables"
              className="ghost-ring inline-flex h-7 shrink-0 items-center gap-1 rounded-[6px] px-2.5 font-mono text-[11px] uppercase tracking-[0.06em] text-ink-secondary transition-colors hover:text-ink"
            >
              <span>Browse</span>
              <ArrowUpRight className="size-3" strokeWidth={1.6} aria-hidden="true" />
            </Link>
          </div>

          {largestTables.length === 0 ? (
            <div className="mt-5 flex flex-1 flex-col items-center justify-center rounded-[6px] border border-dashed border-hairline bg-canvas px-4 py-10 text-center">
              <Layers className="size-5 text-ink-subtle" strokeWidth={1.5} aria-hidden="true" />
              <p className="mt-2 text-[14px] text-ink">No user tables yet</p>
              <p className="mt-1 text-[13px] text-ink-muted">
                Create a table on the Tables page or run CREATE TABLE in the SQL Editor.
              </p>
              <Button
                variant="secondary"
                size="xs"
                className="mt-4"
                onClick={() => navigate("/tables")}
              >
                Go to Tables
              </Button>
            </div>
          ) : (
            <ul className="mt-5 flex-1 space-y-3.5">
              {largestTables.map((t) => {
                const pct = Math.max(4, (t.totalBytes / maxTableBytes) * 100)
                return (
                  <li key={`${t.schema}.${t.name}`}>
                    <div className="flex items-baseline justify-between gap-3">
                      <Link
                        to={`/tables?schema=${encodeURIComponent(t.schema)}&table=${encodeURIComponent(t.name)}`}
                        className="truncate font-mono text-[12px] text-ink hover:underline"
                      >
                        <span className="text-ink-muted">{t.schema}.</span>
                        {t.name}
                      </Link>
                      <span className="shrink-0 font-mono text-[12px] text-ink-secondary tabular-nums">
                        {formatBytes(t.totalBytes)}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center gap-3">
                      <div className="h-1 flex-1 overflow-hidden rounded-full bg-subtle">
                        <div className="h-full bg-ink" style={{ width: `${pct}%` }} />
                      </div>
                      <span className="shrink-0 whitespace-nowrap text-right font-mono text-[11px] text-ink-muted tabular-nums">
                        ~{formatCount(t.rowEstimate)} rows
                      </span>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </Card>
      </section>

      {/* Telemetry Row: Transactions · Schemas · Extensions */}
      <section className="grid gap-4 lg:grid-cols-3">
        {/* Transaction & Tuple Stats */}
        <Card className="p-5">
          <p className="eyebrow text-ink-muted">PG_STAT_DATABASE</p>
          <h3 className="mt-1 text-[17px] font-[450] tracking-[-0.02em] text-ink">
            Transaction & write activity
          </h3>
          <dl className="mt-4 divide-y divide-hairline font-mono text-[12px]">
            <div className="flex items-center justify-between py-2">
              <dt className="text-ink-muted">COMMITS</dt>
              <dd className="text-ink tabular-nums">{formatCount(transactions.commits)}</dd>
            </div>
            <div className="flex items-center justify-between py-2">
              <dt className="text-ink-muted">ROLLBACKS</dt>
              <dd className="text-ink tabular-nums">{formatCount(transactions.rollbacks)}</dd>
            </div>
            <div className="flex items-center justify-between py-2">
              <dt className="text-ink-muted">TUPLES INSERTED</dt>
              <dd className="text-ink tabular-nums">{formatCount(transactions.rowsInserted)}</dd>
            </div>
            <div className="flex items-center justify-between py-2">
              <dt className="text-ink-muted">TUPLES UPDATED</dt>
              <dd className="text-ink tabular-nums">{formatCount(transactions.rowsUpdated)}</dd>
            </div>
            <div className="flex items-center justify-between py-2">
              <dt className="text-ink-muted">TUPLES DELETED</dt>
              <dd className="text-ink tabular-nums">{formatCount(transactions.rowsDeleted)}</dd>
            </div>
          </dl>
        </Card>

        {/* Schemas */}
        <Card className="p-5">
          <div className="flex items-center justify-between">
            <div>
              <p className="eyebrow text-ink-muted">NAMESPACES</p>
              <h3 className="mt-1 text-[17px] font-[450] tracking-[-0.02em] text-ink">
                Schemas ({schemas.length})
              </h3>
            </div>
            <Layers className="size-4 text-ink-subtle" strokeWidth={1.5} />
          </div>

          {schemas.length === 0 ? (
            <p className="mt-6 font-mono text-[12px] text-ink-muted">No user schemas found.</p>
          ) : (
            <ul className="mt-4 divide-y divide-hairline font-mono text-[12px]">
              {schemas.map((s) => (
                <li key={s.name} className="flex items-center justify-between gap-3 py-2">
                  <Link to="/tables" className="truncate text-ink hover:underline">
                    {s.name}
                  </Link>
                  <span className="shrink-0 text-ink-muted tabular-nums">
                    {s.tableCount} tbl · {formatBytes(s.totalBytes)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {/* Installed Extensions */}
        <Card className="p-5">
          <div className="flex items-center justify-between">
            <div>
              <p className="eyebrow text-ink-muted">PG_EXTENSION</p>
              <h3 className="mt-1 text-[17px] font-[450] tracking-[-0.02em] text-ink">
                Installed extensions ({extensions.length})
              </h3>
            </div>
            <Puzzle className="size-4 text-ink-subtle" strokeWidth={1.5} />
          </div>

          {extensions.length === 0 ? (
            <p className="mt-6 font-mono text-[12px] text-ink-muted">
              No extensions reported for this database.
            </p>
          ) : (
            <div className="mt-4 flex flex-wrap gap-1.5">
              {extensions.map((ext) => (
                <span
                  key={ext.name}
                  className="ghost-ring inline-flex items-center gap-1.5 rounded-[4px] bg-canvas px-2 py-1 font-mono text-[11px] text-ink"
                >
                  <span>{ext.name}</span>
                  <span className="text-ink-subtle">{ext.version}</span>
                </span>
              ))}
            </div>
          )}
        </Card>
      </section>
    </div>
  )
}
