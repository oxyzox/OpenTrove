import { useEffect, useMemo, useState } from "react"
import {
  BarChart3,
  Bookmark,
  Braces,
  Check,
  Clock,
  Copy,
  Download,
  FileCode2,
  Play,
  Plus,
  Shield,
  Sparkles,
  Table2,
  Trash2,
} from "lucide-react"
import { useSearchParams } from "react-router-dom"
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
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
import { ConfirmDestructiveDialog } from "@/components/ui/confirm-destructive-dialog"
import { Input } from "@/components/ui/input"
import { ApiError, api } from "@/lib/api"
import { cn } from "@/lib/cn"
import { formatBytes, formatCellValue, formatDurationMs, formatRelativeTime } from "@/lib/format"
import { useTheme } from "@/lib/theme"
import type {
  Connection,
  QueryHistoryEntry,
  QueryResultResponse,
  SavedSnippet,
  TableSummary,
} from "@/types"

const PRESETS = [
  {
    label: "Tables & Sizes",
    sql: `SELECT
  n.nspname AS schema,
  c.relname AS table_name,
  GREATEST(c.reltuples, 0)::bigint AS row_estimate,
  pg_size_pretty(pg_total_relation_size(c.oid)) AS total_size
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE c.relkind IN ('r', 'p')
  AND n.nspname NOT IN ('pg_catalog', 'information_schema')
ORDER BY pg_total_relation_size(c.oid) DESC
LIMIT 25;`,
  },
  {
    label: "Active Sessions",
    sql: `SELECT pid, usename, state, wait_event, left(query, 120) AS query
FROM pg_stat_activity
WHERE datname = current_database()
ORDER BY state, query_start DESC;`,
  },
  {
    label: "Database Info",
    sql: `SELECT
  current_database() AS database,
  current_user AS role,
  pg_size_pretty(pg_database_size(current_database())) AS size,
  version();`,
  },
  {
    label: "Index Usage",
    sql: `SELECT
  schemaname AS schema,
  relname AS table_name,
  indexrelname AS index_name,
  idx_scan AS scans,
  pg_size_pretty(pg_relation_size(indexrelid)) AS size
FROM pg_stat_user_indexes
ORDER BY idx_scan DESC
LIMIT 25;`,
  },
]

function downloadFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export function SqlEditorPage({
  connection,
  onOpenNewConnection,
}: {
  connection: Connection | null
  onOpenNewConnection: () => void
}) {
  const [searchParams] = useSearchParams()
  const paramSql = searchParams.get("sql")

  if (!connection) {
    return (
      <Card className="mx-auto max-w-[540px] p-6">
        <p className="eyebrow text-ink-muted">NO ACTIVE CONNECTION</p>
        <h1 className="mt-2 text-[24px] font-[450] tracking-[-0.04em] text-ink">
          Connect a database to run SQL
        </h1>
        <Button variant="primary" size="sm" className="mt-5" onClick={onOpenNewConnection}>
          <Plus className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
          <span>Add PostgreSQL connection</span>
        </Button>
      </Card>
    )
  }

  return (
    <SqlWorkbench
      key={`${connection.id}-${paramSql ?? ""}`}
      connection={connection}
      initialSql={paramSql ?? PRESETS[0].sql}
    />
  )
}

function SqlWorkbench({
  connection,
  initialSql,
}: {
  connection: Connection
  initialSql: string
}) {
  const { theme } = useTheme()
  const [sql, setSql] = useState(initialSql)
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<QueryResultResponse | null>(null)
  const [resultView, setResultView] = useState<"table" | "chart" | "json">("table")
  const [chartType, setChartType] = useState<"bar" | "area">("bar")
  const [error, setError] = useState<string | null>(null)
  const [history, setHistory] = useState<QueryHistoryEntry[]>([])
  const [snippets, setSnippets] = useState<SavedSnippet[]>([])
  const [schemaTables, setSchemaTables] = useState<TableSummary[]>([])
  const [sidebarTab, setSidebarTab] = useState<"history" | "saved" | "schema">("history")
  const [savingSnippet, setSavingSnippet] = useState(false)
  const [snippetTitle, setSnippetTitle] = useState("")
  const [copied, setCopied] = useState(false)
  const [pendingConfirm, setPendingConfirm] = useState(false)

  useEffect(() => {
    let active = true
    Promise.all([
      api.db.history(connection.id).catch(() => null),
      api.db.snippets(connection.id).catch(() => null),
      api.db.tables(connection.id).catch(() => null),
    ]).then(([h, s, t]) => {
      if (!active) return
      if (h) setHistory(h.history)
      if (s) setSnippets(s.snippets)
      if (t) setSchemaTables(t.tables)
    })
    return () => {
      active = false
    }
  }, [connection.id])

  // Auto-detect chartable label + numeric columns for SQL Result Charting
  const chartAnalysis = useMemo(() => {
    if (!result || result.rows.length === 0 || result.columns.length < 2) return null
    const numericCols = result.columns.filter((col) => {
      const sample = result.rows.slice(0, 20).map((r) => r[col]).filter((v) => v !== null && v !== undefined)
      return sample.length > 0 && sample.every((v) => !Number.isNaN(Number(v)))
    })
    if (numericCols.length === 0) return null
    const labelCol = result.columns.find((c) => !numericCols.includes(c)) ?? result.columns[0]
    const valueCol = numericCols[0] === labelCol ? numericCols[1] : numericCols[0]
    if (!valueCol) return null
    const points = result.rows.slice(0, 40).map((r) => ({
      label: formatCellValue(r[labelCol]).slice(0, 24),
      value: Number(r[valueCol]),
    }))
    return { labelCol, valueCol, points }
  }, [result])

  async function runStatement(statement: string, confirmDestructive = false) {
    const trimmed = statement.trim()
    if (!trimmed) {
      setError("Enter a SQL statement to execute.")
      return
    }
    setRunning(true)
    setError(null)
    try {
      const res = await api.db.query(connection.id, trimmed, confirmDestructive)
      setResult(res)
      const h = await api.db.history(connection.id).catch(() => null)
      if (h) setHistory(h.history)
    } catch (err) {
      if (err instanceof ApiError && err.code === "CONFIRM_DESTRUCTIVE") {
        setPendingConfirm(true)
      } else {
        setError(err instanceof Error ? err.message : "Query execution failed.")
        const h = await api.db.history(connection.id).catch(() => null)
        if (h) setHistory(h.history)
      }
    } finally {
      setRunning(false)
    }
  }

  function runExplain() {
    const trimmed = sql.trim().replace(/;+\s*$/, "")
    if (!trimmed) {
      setError("Enter a SQL statement to explain.")
      return
    }
    const prefix = /^EXPLAIN\b/i.test(trimmed) ? "" : "EXPLAIN (FORMAT TEXT) "
    void runStatement(`${prefix}${trimmed};`, false)
  }

  async function handleSaveSnippet() {
    const title = snippetTitle.trim()
    if (!title || !sql.trim()) {
      toast.error("Provide a title and SQL statement to save")
      return
    }
    try {
      const res = await api.db.saveSnippet(connection.id, { title, sql: sql.trim() })
      setSnippets((prev) => [res.snippet, ...prev])
      setSnippetTitle("")
      setSavingSnippet(false)
      setSidebarTab("saved")
      toast.success(`Saved snippet "${res.snippet.title}"`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save snippet")
    }
  }

  async function handleDeleteSnippet(id: string) {
    try {
      await api.db.deleteSnippet(connection.id, id)
      setSnippets((prev) => prev.filter((s) => s.id !== id))
      toast.success("Snippet deleted")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete snippet")
    }
  }

  function exportCsv() {
    if (!result) return
    const escape = (v: string) => `"${v.replace(/"/g, '""')}"`
    const header = result.columns.map(escape).join(",")
    const body = result.rows
      .map((row) => result.columns.map((c) => escape(formatCellValue(row[c]))).join(","))
      .join("\n")
    downloadFile(`${connection.database}-query.csv`, `${header}\n${body}`, "text/csv")
  }

  function exportJson() {
    if (!result) return
    downloadFile(
      `${connection.database}-query.json`,
      JSON.stringify(result.rows, null, 2),
      "application/json",
    )
  }

  async function copyMarkdown() {
    if (!result || result.columns.length === 0) return
    const head = `| ${result.columns.join(" | ")} |`
    const sep = `| ${result.columns.map(() => "---").join(" | ")} |`
    const body = result.rows
      .slice(0, 100)
      .map(
        (r) =>
          `| ${result.columns.map((c) => formatCellValue(r[c]).replace(/\|/g, "\\|")).join(" | ")} |`,
      )
      .join("\n")
    try {
      await navigator.clipboard.writeText(`${head}\n${sep}\n${body}`)
      toast.success("Copied Markdown table")
    } catch {
      toast.error("Clipboard unavailable")
    }
  }

  async function copySql() {
    try {
      await navigator.clipboard.writeText(sql)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
      toast.success("SQL copied")
    } catch {
      toast.error("Clipboard unavailable")
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow text-ink-muted">
            {connection.name} · {connection.database}
          </p>
          <h1 className="mt-1.5 text-[30px] font-[450] leading-[1.1] tracking-[-1.5px] text-ink">
            SQL Editor
          </h1>
        </div>
        <Badge variant={connection.readOnly ? "neutral" : "green"}>
          <Shield className="size-3" strokeWidth={1.6} aria-hidden="true" />
          {connection.readOnly ? "Read-only transaction enforced" : "Read / Write enabled"}
        </Badge>
      </div>

      {/* Presets */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="eyebrow text-ink-muted">TEMPLATES</span>
        {PRESETS.map((p) => (
          <button
            key={p.label}
            type="button"
            onClick={() => setSql(p.sql)}
            className="ghost-ring rounded-full bg-card px-3 py-1 font-mono text-[11px] text-ink-secondary transition-colors hover:text-ink"
          >
            {p.label}
          </button>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_290px]">
        {/* Editor + Results */}
        <div className="min-w-0 space-y-4">
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline bg-canvas px-4 py-2.5">
              <span className="flex items-center gap-2 font-mono text-[12px] text-ink">
                <BrandMark className="size-3.5" />
                query.sql
                <span className="text-ink-subtle">· ⌘/Ctrl + Enter</span>
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => setSavingSnippet((v) => !v)}
                >
                  <Bookmark className="size-3.5" strokeWidth={1.6} />
                  <span>Save</span>
                </Button>
                <Button variant="ghost" size="xs" onClick={() => void copySql()}>
                  {copied ? (
                    <Check className="size-3.5 text-terminal-green" />
                  ) : (
                    <Copy className="size-3.5" strokeWidth={1.6} />
                  )}
                  <span>{copied ? "Copied" : "Copy"}</span>
                </Button>
                <Button variant="ghost" size="xs" onClick={() => setSql("")}>
                  <Trash2 className="size-3.5" strokeWidth={1.6} />
                  <span>Clear</span>
                </Button>
              </div>
            </div>

            {savingSnippet && (
              <div className="flex flex-wrap items-center gap-2 border-b border-hairline bg-subtle/50 px-4 py-2.5">
                <Input
                  value={snippetTitle}
                  onChange={(e) => setSnippetTitle(e.target.value)}
                  placeholder="Snippet title (e.g. Monthly revenue)"
                  className="h-8 max-w-[280px] text-[13px]"
                />
                <Button variant="primary" size="xs" onClick={() => void handleSaveSnippet()}>
                  Save snippet
                </Button>
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => {
                    setSavingSnippet(false)
                    setSnippetTitle("")
                  }}
                >
                  Cancel
                </Button>
              </div>
            )}

            <label htmlFor="sql-textarea" className="sr-only">
              SQL statement
            </label>
            <textarea
              id="sql-textarea"
              value={sql}
              onChange={(e) => setSql(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                  e.preventDefault()
                  void runStatement(sql, false)
                }
              }}
              rows={9}
              spellCheck={false}
              placeholder="SELECT * FROM information_schema.tables LIMIT 25;"
              className="block w-full resize-y border-0 bg-card p-4 font-mono text-[13px] leading-[1.6] text-ink placeholder:text-ink-subtle focus:outline-none"
            />

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-hairline bg-canvas px-4 py-2.5">
              <p className="font-mono text-[11px] text-ink-muted">
                {connection.readOnly
                  ? "Executed inside BEGIN TRANSACTION READ ONLY."
                  : "Destructive statements require typing the database name to confirm."}
              </p>
              <div className="flex shrink-0 items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={runExplain}
                  disabled={running}
                >
                  <Sparkles className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                  <span>Explain</span>
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => void runStatement(sql, false)}
                  disabled={running}
                >
                  <Play className="size-3.5 fill-current" strokeWidth={1.6} aria-hidden="true" />
                  <span>{running ? "Running…" : "Execute"}</span>
                </Button>
              </div>
            </div>
          </Card>

          {error && (
            <Card className="border border-danger/35 bg-danger-bg p-4">
              <p className="eyebrow text-danger">POSTGRESQL ERROR</p>
              <pre className="mt-1.5 font-mono text-[12px] leading-[1.55] whitespace-pre-wrap text-danger">
                {error}
              </pre>
            </Card>
          )}

          {result && (
            <Card className="overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="green">✓ {result.command}</Badge>
                  <span className="font-mono text-[12px] text-ink-secondary tabular-nums">
                    {result.rowCount} {result.rowCount === 1 ? "row" : "rows"} ·{" "}
                    {formatDurationMs(result.durationMs)}
                  </span>
                  {result.truncated && (
                    <Badge variant="neutral">SHOWING FIRST 1,000 ROWS</Badge>
                  )}
                </div>

                {result.columns.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="ghost-ring inline-flex rounded-[6px] bg-canvas p-0.5">
                      {(
                        [
                          { id: "table", label: "Table", icon: Table2 },
                          { id: "chart", label: "Chart", icon: BarChart3 },
                          { id: "json", label: "JSON", icon: Braces },
                        ] as const
                      ).map((v) => {
                        const Icon = v.icon
                        return (
                          <button
                            key={v.id}
                            type="button"
                            onClick={() => setResultView(v.id)}
                            className={cn(
                              "inline-flex items-center gap-1 rounded-[4px] px-2 py-1 font-mono text-[10px] uppercase tracking-[0.06em] transition-colors",
                              resultView === v.id
                                ? "bg-inverted text-inverted-fg"
                                : "text-ink-muted hover:text-ink",
                            )}
                          >
                            <Icon className="size-3" strokeWidth={1.6} />
                            <span>{v.label}</span>
                          </button>
                        )
                      })}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <Button variant="secondary" size="xs" onClick={() => void copyMarkdown()}>
                        <FileCode2 className="size-3" strokeWidth={1.6} />
                        <span>MD</span>
                      </Button>
                      <Button variant="secondary" size="xs" onClick={exportCsv}>
                        <Download className="size-3" strokeWidth={1.6} />
                        <span>CSV</span>
                      </Button>
                      <Button variant="secondary" size="xs" onClick={exportJson}>
                        <Download className="size-3" strokeWidth={1.6} />
                        <span>JSON</span>
                      </Button>
                    </div>
                  </div>
                )}
              </div>

              {result.columns.length > 0 ? (
                resultView === "json" ? (
                  <pre className="max-h-[420px] overflow-auto bg-canvas p-4 font-mono text-[12px] leading-[1.55] text-ink">
                    <code>{JSON.stringify(result.rows, null, 2)}</code>
                  </pre>
                ) : resultView === "chart" ? (
                  chartAnalysis ? (
                    <div className="p-4">
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <p className="font-mono text-[11px] text-ink-muted">
                          PLOTTING <span className="text-ink">{chartAnalysis.valueCol}</span> BY{" "}
                          <span className="text-ink">{chartAnalysis.labelCol}</span> (
                          {chartAnalysis.points.length} pts)
                        </p>
                        <div className="ghost-ring inline-flex rounded-[6px] bg-canvas p-0.5">
                          {(["bar", "area"] as const).map((ct) => (
                            <button
                              key={ct}
                              type="button"
                              onClick={() => setChartType(ct)}
                              className={cn(
                                "rounded-[4px] px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.06em]",
                                chartType === ct
                                  ? "bg-inverted text-inverted-fg"
                                  : "text-ink-muted hover:text-ink",
                              )}
                            >
                              {ct}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="h-[280px] w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          {chartType === "bar" ? (
                            <BarChart data={chartAnalysis.points} margin={{ top: 8, right: 12, left: 0, bottom: 8 }}>
                              <CartesianGrid
                                stroke={theme === "dark" ? "#242424" : "#ebebeb"}
                                strokeDasharray="3 4"
                                vertical={false}
                              />
                              <XAxis
                                dataKey="label"
                                tickLine={false}
                                axisLine={false}
                                tick={{
                                  fill: theme === "dark" ? "#888888" : "#666666",
                                  fontSize: 11,
                                  fontFamily: "Geist Mono Variable, monospace",
                                }}
                              />
                              <YAxis
                                tickLine={false}
                                axisLine={false}
                                tick={{
                                  fill: theme === "dark" ? "#888888" : "#666666",
                                  fontSize: 11,
                                  fontFamily: "Geist Mono Variable, monospace",
                                }}
                              />
                              <Tooltip
                                contentStyle={{
                                  backgroundColor: theme === "dark" ? "#111111" : "#ffffff",
                                  border: `1px solid ${theme === "dark" ? "#242424" : "#ebebeb"}`,
                                  borderRadius: "6px",
                                  fontFamily: "Geist Mono Variable, monospace",
                                  fontSize: "12px",
                                }}
                              />
                              <Bar
                                dataKey="value"
                                name={chartAnalysis.valueCol}
                                fill={theme === "dark" ? "#ededed" : "#171717"}
                                radius={[3, 3, 0, 0]}
                                isAnimationActive={false}
                              />
                            </BarChart>
                          ) : (
                            <AreaChart data={chartAnalysis.points} margin={{ top: 8, right: 12, left: 0, bottom: 8 }}>
                              <CartesianGrid
                                stroke={theme === "dark" ? "#242424" : "#ebebeb"}
                                strokeDasharray="3 4"
                                vertical={false}
                              />
                              <XAxis
                                dataKey="label"
                                tickLine={false}
                                axisLine={false}
                                tick={{
                                  fill: theme === "dark" ? "#888888" : "#666666",
                                  fontSize: 11,
                                  fontFamily: "Geist Mono Variable, monospace",
                                }}
                              />
                              <YAxis
                                tickLine={false}
                                axisLine={false}
                                tick={{
                                  fill: theme === "dark" ? "#888888" : "#666666",
                                  fontSize: 11,
                                  fontFamily: "Geist Mono Variable, monospace",
                                }}
                              />
                              <Tooltip
                                contentStyle={{
                                  backgroundColor: theme === "dark" ? "#111111" : "#ffffff",
                                  border: `1px solid ${theme === "dark" ? "#242424" : "#ebebeb"}`,
                                  borderRadius: "6px",
                                  fontFamily: "Geist Mono Variable, monospace",
                                  fontSize: "12px",
                                }}
                              />
                              <Area
                                type="monotone"
                                dataKey="value"
                                name={chartAnalysis.valueCol}
                                stroke={theme === "dark" ? "#ededed" : "#171717"}
                                fill={theme === "dark" ? "#ededed" : "#171717"}
                                fillOpacity={0.09}
                                strokeWidth={1.75}
                                isAnimationActive={false}
                              />
                            </AreaChart>
                          )}
                        </ResponsiveContainer>
                      </div>
                    </div>
                  ) : (
                    <div className="px-6 py-12 text-center font-mono text-[12px] text-ink-muted">
                      Return at least one label column and one numeric column (e.g.{" "}
                      <span className="text-ink">SELECT table_name, row_estimate ...</span>) to chart results.
                    </div>
                  )
                ) : (
                <div className="max-h-[420px] overflow-auto">
                  <table className="min-w-full text-left">
                    <thead className="sticky top-0 z-10 bg-canvas">
                      <tr>
                        {result.columns.map((col) => (
                          <th
                            key={col}
                            scope="col"
                            className="border-b border-hairline px-3 py-2 font-mono text-[11px] uppercase tracking-[0.06em] text-ink-muted whitespace-nowrap"
                          >
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {result.rows.map((row, idx) => (
                        <tr key={idx} className="hover:bg-subtle/60">
                          {result.columns.map((col) => {
                            const val = row[col]
                            const isNull = val === null || val === undefined
                            return (
                              <td
                                key={col}
                                className="max-w-[360px] truncate border-b border-hairline px-3 py-2 font-mono text-[12px] tabular-nums"
                                title={isNull ? "NULL" : formatCellValue(val)}
                              >
                                {isNull ? (
                                  <span className="italic text-ink-subtle">NULL</span>
                                ) : (
                                  formatCellValue(val)
                                )}
                              </td>
                            )
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                )
              ) : (
                <p className="px-4 py-6 font-mono text-[12px] text-ink-muted">
                  Command completed with {result.rowCount} affected rows.
                </p>
              )}
            </Card>
          )}
        </div>

        {/* History + Saved Snippets + Schema Helper Sidebar */}
        <Card className="flex max-h-[640px] flex-col overflow-hidden">
          <div className="grid grid-cols-3 border-b border-hairline bg-canvas p-1">
            <button
              type="button"
              onClick={() => setSidebarTab("history")}
              className={cn(
                "flex items-center justify-center gap-1 rounded-[4px] py-1.5 font-mono text-[10px] uppercase tracking-[0.05em] transition-colors",
                sidebarTab === "history"
                  ? "bg-card text-ink ghost-ring"
                  : "text-ink-muted hover:text-ink",
              )}
            >
              <Clock className="size-3" strokeWidth={1.6} />
              <span>History</span>
            </button>
            <button
              type="button"
              onClick={() => setSidebarTab("saved")}
              className={cn(
                "flex items-center justify-center gap-1 rounded-[4px] py-1.5 font-mono text-[10px] uppercase tracking-[0.05em] transition-colors",
                sidebarTab === "saved"
                  ? "bg-card text-ink ghost-ring"
                  : "text-ink-muted hover:text-ink",
              )}
            >
              <Bookmark className="size-3" strokeWidth={1.6} />
              <span>Saved</span>
            </button>
            <button
              type="button"
              onClick={() => setSidebarTab("schema")}
              className={cn(
                "flex items-center justify-center gap-1 rounded-[4px] py-1.5 font-mono text-[10px] uppercase tracking-[0.05em] transition-colors",
                sidebarTab === "schema"
                  ? "bg-card text-ink ghost-ring"
                  : "text-ink-muted hover:text-ink",
              )}
            >
              <Table2 className="size-3" strokeWidth={1.6} />
              <span>Tables</span>
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-2">
            {sidebarTab === "schema" ? (
              schemaTables.length === 0 ? (
                <p className="px-2 py-8 text-center font-mono text-[11px] text-ink-muted">
                  No user tables found in {connection.database}.
                </p>
              ) : (
                <ul className="space-y-1">
                  {schemaTables.map((t) => (
                    <li key={`${t.schema}.${t.name}`}>
                      <button
                        type="button"
                        onClick={() =>
                          setSql(`SELECT * FROM "${t.schema}"."${t.name}" LIMIT 50;`)
                        }
                        className="ghost-ring flex w-full items-center justify-between gap-2 rounded-[6px] bg-canvas px-2.5 py-2 text-left transition-colors hover:bg-subtle"
                      >
                        <span className="truncate font-mono text-[11px] text-ink">
                          <span className="text-ink-muted">{t.schema}.</span>
                          {t.name}
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-ink-muted tabular-nums">
                          {formatBytes(t.totalBytes)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )
            ) : sidebarTab === "history" ? (
              history.length === 0 ? (
                <p className="px-2 py-8 text-center font-mono text-[11px] text-ink-muted">
                  Executed queries appear here.
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {history.map((item) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => setSql(item.sql)}
                        className="ghost-ring block w-full rounded-[6px] bg-canvas p-2.5 text-left transition-colors hover:bg-subtle"
                      >
                        <p className="line-clamp-2 font-mono text-[11px] leading-[1.45] text-ink">
                          {item.sql}
                        </p>
                        <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] text-ink-muted">
                          <span
                            className={
                              item.status === "ok" ? "text-terminal-green" : "text-danger"
                            }
                          >
                            {item.status === "ok"
                              ? `✓ ${item.durationMs}ms`
                              : "✕ error"}
                          </span>
                          <span>{formatRelativeTime(item.executedAt)}</span>
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              )
            ) : snippets.length === 0 ? (
              <p className="px-2 py-8 text-center font-mono text-[11px] text-ink-muted">
                Click “Save” above the editor to bookmark queries.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {snippets.map((s) => (
                  <li
                    key={s.id}
                    className="ghost-ring flex items-start justify-between gap-2 rounded-[6px] bg-canvas p-2.5 transition-colors hover:bg-subtle"
                  >
                    <button
                      type="button"
                      onClick={() => setSql(s.sql)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <p className="truncate text-[12px] font-medium text-ink">{s.title}</p>
                      <p className="mt-1 line-clamp-2 font-mono text-[11px] text-ink-muted">
                        {s.sql}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSnippet(s.id)}
                      aria-label={`Delete snippet ${s.title}`}
                      className="flex size-6 shrink-0 items-center justify-center rounded-[4px] text-ink-muted hover:bg-danger-bg hover:text-danger"
                    >
                      <Trash2 className="size-3" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>
      </div>

      <ConfirmDestructiveDialog
        open={pendingConfirm}
        onClose={() => setPendingConfirm(false)}
        title="Confirm destructive SQL statement"
        description={`This query contains a DROP, TRUNCATE, or DELETE statement against "${connection.database}". Type the database name to proceed.`}
        expectedText={connection.database}
        confirmLabel="Execute statement"
        onConfirm={async () => {
          await runStatement(sql, true)
        }}
      />
    </div>
  )
}
