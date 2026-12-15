import { useEffect, useMemo, useState, type FormEvent } from "react"
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  KeyRound,
  Plus,
  RefreshCw,
  Search,
  Table2,
  TerminalSquare,
  Trash2,
} from "lucide-react"
import { useNavigate, useSearchParams } from "react-router-dom"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { ConfirmDestructiveDialog } from "@/components/ui/confirm-destructive-dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Modal } from "@/components/ui/modal"
import { Skeleton } from "@/components/ui/skeleton"
import { api } from "@/lib/api"
import { cn } from "@/lib/cn"
import { formatBytes, formatCellValue, formatCount } from "@/lib/format"
import type {
  ColumnMeta,
  Connection,
  CreateTableColumnInput,
  TableRowsResponse,
  TableStructureResponse,
  TableSummary,
} from "@/types"

const PAGE_SIZE = 50

export function TablesPage({
  connection,
  onOpenNewConnection,
}: {
  connection: Connection | null
  onOpenNewConnection: () => void
}) {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const [tables, setTables] = useState<TableSummary[]>([])
  const [tablesLoading, setTablesLoading] = useState(Boolean(connection))
  const [tablesError, setTablesError] = useState<string | null>(null)
  const [tableFilter, setTableFilter] = useState("")
  const [reloadTablesTick, setReloadTablesTick] = useState(0)

  const selectedSchema = searchParams.get("schema")
  const selectedTable = searchParams.get("table")

  const [rowsData, setRowsData] = useState<TableRowsResponse | null>(null)
  const [rowsLoading, setRowsLoading] = useState(false)
  const [rowsError, setRowsError] = useState<string | null>(null)
  const [viewTab, setViewTab] = useState<"data" | "structure">("data")
  const [structure, setStructure] = useState<TableStructureResponse | null>(null)
  const [structureLoading, setStructureLoading] = useState(false)
  const [rowSearch, setRowSearch] = useState("")
  const [appliedSearch, setAppliedSearch] = useState("")
  const [offset, setOffset] = useState(0)
  const [sortBy, setSortBy] = useState("")
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc")
  const [reloadRowsTick, setReloadRowsTick] = useState(0)

  // Modals
  const [createTableOpen, setCreateTableOpen] = useState(false)
  const [insertOpen, setInsertOpen] = useState(false)
  const [editingRow, setEditingRow] = useState<Record<string, unknown> | null>(null)
  const [deletingRow, setDeletingRow] = useState<Record<string, unknown> | null>(null)
  const [truncateOpen, setTruncateOpen] = useState(false)
  const [dropOpen, setDropOpen] = useState(false)

  useEffect(() => {
    if (!connection) {
      setTables([])
      setTablesLoading(false)
      return
    }
    let active = true
    setTablesLoading(true)
    setTablesError(null)
    api.db
      .tables(connection.id)
      .then((res) => {
        if (!active) return
        setTables(res.tables)
        setTablesLoading(false)
      })
      .catch((err: unknown) => {
        if (!active) return
        setTablesError(err instanceof Error ? err.message : "Failed to load tables.")
        setTablesLoading(false)
      })
    return () => {
      active = false
    }
  }, [connection, reloadTablesTick])

  const activeSummary = useMemo(() => {
    if (selectedSchema && selectedTable) {
      return (
        tables.find((t) => t.schema === selectedSchema && t.name === selectedTable) ?? null
      )
    }
    return tables[0] ?? null
  }, [tables, selectedSchema, selectedTable])

  const filteredTables = useMemo(() => {
    const q = tableFilter.trim().toLowerCase()
    if (!q) return tables
    return tables.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        `${t.schema}.${t.name}`.toLowerCase().includes(q),
    )
  }, [tables, tableFilter])

  useEffect(() => {
    if (!connection || !activeSummary) {
      setRowsData(null)
      return
    }
    let active = true
    setRowsLoading(true)
    setRowsError(null)
    api.db
      .rows(connection.id, activeSummary.schema, activeSummary.name, {
        limit: PAGE_SIZE,
        offset,
        search: appliedSearch || undefined,
        sortBy: sortBy || undefined,
        sortDir,
      })
      .then((res) => {
        if (!active) return
        setRowsData(res)
        setRowsLoading(false)
      })
      .catch((err: unknown) => {
        if (!active) return
        setRowsError(err instanceof Error ? err.message : "Failed to load rows.")
        setRowsLoading(false)
      })
    return () => {
      active = false
    }
  }, [connection, activeSummary, offset, appliedSearch, sortBy, sortDir, reloadRowsTick])

  useEffect(() => {
    if (!connection || !activeSummary || viewTab !== "structure") {
      return
    }
    let active = true
    setStructureLoading(true)
    api.db
      .structure(connection.id, activeSummary.schema, activeSummary.name)
      .then((res) => {
        if (!active) return
        setStructure(res)
        setStructureLoading(false)
      })
      .catch(() => {
        if (active) setStructureLoading(false)
      })
    return () => {
      active = false
    }
  }, [connection, activeSummary, viewTab, reloadRowsTick])

  function selectTable(t: TableSummary) {
    setSearchParams({ schema: t.schema, table: t.name })
    setOffset(0)
    setSortBy("")
    setSortDir("asc")
    setRowSearch("")
    setAppliedSearch("")
  }

  function handleSort(columnName: string) {
    setOffset(0)
    if (sortBy === columnName) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"))
    } else {
      setSortBy(columnName)
      setSortDir("asc")
    }
  }

  if (!connection) {
    return (
      <Card className="mx-auto max-w-[540px] p-6">
        <p className="eyebrow text-ink-muted">NO ACTIVE CONNECTION</p>
        <h1 className="mt-2 text-[24px] font-[450] tracking-[-0.04em] text-ink">
          Connect a database to browse tables
        </h1>
        <Button variant="primary" size="sm" className="mt-5" onClick={onOpenNewConnection}>
          <Plus className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
          <span>Add PostgreSQL connection</span>
        </Button>
      </Card>
    )
  }

  const fullTableName = activeSummary ? `${activeSummary.schema}.${activeSummary.name}` : ""
  const canWrite = !connection.readOnly
  const hasPk = (rowsData?.primaryKeys.length ?? 0) > 0

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow text-ink-muted">
            {connection.database} · SCHEMA EXPLORER
          </p>
          <h1 className="mt-1.5 text-[30px] font-[450] leading-[1.1] tracking-[-1.5px] text-ink">
            Tables & Records
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant={canWrite ? "green" : "neutral"}>
            {canWrite ? "Read / Write" : "Read-only"}
          </Badge>
          {canWrite && (
            <Button variant="primary" size="sm" onClick={() => setCreateTableOpen(true)}>
              <Plus className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
              <span>New table</span>
            </Button>
          )}
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setReloadTablesTick((t) => t + 1)
              setReloadRowsTick((t) => t + 1)
            }}
          >
            <RefreshCw className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
            <span>Refresh</span>
          </Button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
        {/* Left: Tables list */}
        <Card className="flex max-h-[680px] flex-col overflow-hidden">
          <div className="border-b border-hairline p-3">
            <label className="relative block">
              <span className="sr-only">Filter tables</span>
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-subtle"
                strokeWidth={1.6}
                aria-hidden="true"
              />
              <input
                value={tableFilter}
                onChange={(e) => setTableFilter(e.target.value)}
                placeholder="Filter tables…"
                className="ghost-ring h-8 w-full rounded-[6px] bg-canvas pl-8 pr-2.5 text-[13px] text-ink placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-ink/80"
              />
            </label>
          </div>

          <div className="flex-1 overflow-y-auto p-1.5">
            {tablesLoading ? (
              <div className="space-y-1.5 p-2">
                {[0, 1, 2, 3, 4].map((i) => (
                  <Skeleton key={i} className="h-10" />
                ))}
              </div>
            ) : tablesError ? (
              <p className="p-3 font-mono text-[12px] text-danger">{tablesError}</p>
            ) : filteredTables.length === 0 ? (
              <p className="px-3 py-8 text-center text-[13px] text-ink-muted">
                No tables found.
              </p>
            ) : (
              <ul className="space-y-0.5">
                {filteredTables.map((t) => {
                  const isActive =
                    activeSummary?.schema === t.schema && activeSummary?.name === t.name
                  return (
                    <li key={`${t.schema}.${t.name}`}>
                      <button
                        type="button"
                        onClick={() => selectTable(t)}
                        className={cn(
                          "flex w-full items-center justify-between gap-2 rounded-[4px] px-2.5 py-2 text-left transition-colors",
                          isActive
                            ? "bg-inverted text-inverted-fg"
                            : "text-ink hover:bg-subtle",
                        )}
                      >
                        <div className="min-w-0">
                          <p className="truncate font-mono text-[12px]">
                            <span className={isActive ? "opacity-65" : "text-ink-muted"}>
                              {t.schema}.
                            </span>
                            {t.name}
                          </p>
                          <p
                            className={cn(
                              "mt-0.5 font-mono text-[10px] tabular-nums",
                              isActive ? "opacity-75" : "text-ink-muted",
                            )}
                          >
                            ~{formatCount(t.rowEstimate)} rows · {formatBytes(t.totalBytes)}
                          </p>
                        </div>
                        {t.primaryKeys.length > 0 && (
                          <KeyRound
                            className={cn(
                              "size-3 shrink-0",
                              isActive ? "opacity-75" : "text-ink-subtle",
                            )}
                            strokeWidth={1.6}
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </Card>

        {/* Right: Active Table Records */}
        <Card className="flex min-w-0 flex-col overflow-hidden">
          {!activeSummary ? (
            <div className="flex flex-1 flex-col items-center justify-center px-6 py-20 text-center">
              <Table2 className="size-6 text-ink-subtle" strokeWidth={1.5} aria-hidden="true" />
              <p className="mt-3 text-[15px] text-ink">Select a table to inspect records</p>
              <p className="mt-1 text-[13px] text-ink-muted">
                Browse rows, search values, insert or edit records, and view table statistics.
              </p>
            </div>
          ) : (
            <>
              {/* Table toolbar */}
              <div className="flex flex-col gap-3 border-b border-hairline px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="truncate font-mono text-[15px] font-medium text-ink">
                      {fullTableName}
                    </h2>
                    <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                      {formatBytes(activeSummary.totalBytes)} (idx{" "}
                      {formatBytes(activeSummary.indexBytes)})
                    </span>
                    {!hasPk && rowsData && (
                      <Badge variant="neutral">NO PK · READ-ONLY ROWS</Badge>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <div className="ghost-ring inline-flex rounded-[6px] bg-canvas p-0.5">
                    <button
                      type="button"
                      onClick={() => setViewTab("data")}
                      className={cn(
                        "rounded-[4px] px-2.5 py-1 font-mono text-[11px] uppercase tracking-[0.06em] transition-colors",
                        viewTab === "data"
                          ? "bg-inverted text-inverted-fg"
                          : "text-ink-muted hover:text-ink",
                      )}
                    >
                      Data
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewTab("structure")}
                      className={cn(
                        "rounded-[4px] px-2.5 py-1 font-mono text-[11px] uppercase tracking-[0.06em] transition-colors",
                        viewTab === "structure"
                          ? "bg-inverted text-inverted-fg"
                          : "text-ink-muted hover:text-ink",
                      )}
                    >
                      Structure
                    </button>
                  </div>

                  {canWrite && (
                    <Button variant="primary" size="xs" onClick={() => setInsertOpen(true)}>
                      <Plus className="size-3.5" strokeWidth={1.7} aria-hidden="true" />
                      <span>Insert row</span>
                    </Button>
                  )}
                  <Button
                    variant="secondary"
                    size="xs"
                    onClick={() =>
                      navigate(
                        `/sql?sql=${encodeURIComponent(`SELECT * FROM "${activeSummary.schema}"."${activeSummary.name}" LIMIT 100;`)}`,
                      )
                    }
                  >
                    <TerminalSquare className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                    <span>SQL</span>
                  </Button>
                  {canWrite && (
                    <>
                      <Button
                        variant="danger"
                        size="xs"
                        onClick={() => setTruncateOpen(true)}
                      >
                        Truncate
                      </Button>
                      <Button
                        variant="danger"
                        size="xs"
                        onClick={() => setDropOpen(true)}
                      >
                        Drop
                      </Button>
                    </>
                  )}
                </div>
              </div>

              {viewTab === "structure" ? (
                <div className="space-y-5 p-4">
                  {structureLoading && !structure ? (
                    <div className="space-y-2">
                      {[0, 1, 2, 3].map((i) => (
                        <Skeleton key={i} className="h-9" />
                      ))}
                    </div>
                  ) : structure ? (
                    <>
                      <div>
                        <p className="eyebrow mb-2 text-ink-muted">
                          COLUMNS ({structure.columns.length})
                        </p>
                        <div className="overflow-x-auto rounded-[6px] border border-hairline">
                          <table className="min-w-full text-left">
                            <thead className="bg-canvas">
                              <tr>
                                <th className="border-b border-hairline px-3 py-2 font-mono text-[11px] uppercase tracking-[0.06em] text-ink-muted">
                                  Column
                                </th>
                                <th className="border-b border-hairline px-3 py-2 font-mono text-[11px] uppercase tracking-[0.06em] text-ink-muted">
                                  Type
                                </th>
                                <th className="border-b border-hairline px-3 py-2 font-mono text-[11px] uppercase tracking-[0.06em] text-ink-muted">
                                  Nullable
                                </th>
                                <th className="border-b border-hairline px-3 py-2 font-mono text-[11px] uppercase tracking-[0.06em] text-ink-muted">
                                  Default
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {structure.columns.map((c) => (
                                <tr key={c.name} className="hover:bg-subtle/50">
                                  <td className="border-b border-hairline px-3 py-2 font-mono text-[12px] text-ink">
                                    <span className="inline-flex items-center gap-1.5">
                                      {c.isPrimaryKey && (
                                        <KeyRound className="size-3 text-ink" strokeWidth={1.7} />
                                      )}
                                      {c.name}
                                    </span>
                                  </td>
                                  <td className="border-b border-hairline px-3 py-2 font-mono text-[12px] text-ink-secondary">
                                    {c.dataType} ({c.udtName})
                                  </td>
                                  <td className="border-b border-hairline px-3 py-2 font-mono text-[11px] text-ink-muted">
                                    {c.isNullable ? "NULL" : "NOT NULL"}
                                  </td>
                                  <td className="border-b border-hairline px-3 py-2 font-mono text-[11px] text-ink-muted">
                                    {c.defaultValue ?? "—"}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>

                      <div>
                        <p className="eyebrow mb-2 text-ink-muted">
                          INDEXES ({structure.indexes.length})
                        </p>
                        {structure.indexes.length === 0 ? (
                          <p className="font-mono text-[12px] text-ink-muted">No indexes.</p>
                        ) : (
                          <ul className="space-y-2">
                            {structure.indexes.map((idx) => (
                              <li
                                key={idx.name}
                                className="rounded-[6px] border border-hairline bg-canvas p-3 font-mono text-[12px]"
                              >
                                <p className="font-medium text-ink">{idx.name}</p>
                                <p className="mt-1 break-all text-[11px] text-ink-muted">
                                  {idx.definition}
                                </p>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>

                      {structure.foreignKeys.length > 0 && (
                        <div>
                          <p className="eyebrow mb-2 text-ink-muted">
                            FOREIGN KEYS ({structure.foreignKeys.length})
                          </p>
                          <ul className="space-y-1.5 font-mono text-[12px]">
                            {structure.foreignKeys.map((fk) => (
                              <li
                                key={fk.name}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-hairline bg-canvas px-3 py-2"
                              >
                                <span className="text-ink">
                                  {fk.column} → {fk.references}
                                </span>
                                <span className="text-[11px] text-ink-muted">{fk.name}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </>
                  ) : null}
                </div>
              ) : (
                <>
              {/* Search + pagination bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline bg-canvas px-4 py-2.5">
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    setOffset(0)
                    setAppliedSearch(rowSearch.trim())
                  }}
                  className="flex items-center gap-2"
                >
                  <label className="relative block">
                    <span className="sr-only">Search records</span>
                    <Search
                      className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-subtle"
                      strokeWidth={1.6}
                      aria-hidden="true"
                    />
                    <input
                      value={rowSearch}
                      onChange={(e) => setRowSearch(e.target.value)}
                      placeholder="Search any column… (Enter)"
                      className="ghost-ring h-7 w-[220px] rounded-[6px] bg-card pl-8 pr-2.5 text-[12px] text-ink placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-ink/80"
                    />
                  </label>
                  {appliedSearch && (
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => {
                        setRowSearch("")
                        setAppliedSearch("")
                        setOffset(0)
                      }}
                    >
                      Clear
                    </Button>
                  )}
                </form>

                <div className="flex items-center gap-3">
                  {rowsData && (
                    <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                      ROWS {offset + 1}–{offset + rowsData.rows.length} · {rowsData.durationMs}ms
                    </span>
                  )}
                  <div className="flex items-center gap-1">
                    <Button
                      variant="secondary"
                      size="xs"
                      disabled={offset === 0 || rowsLoading}
                      onClick={() => setOffset((o) => Math.max(0, o - PAGE_SIZE))}
                      aria-label="Previous page"
                    >
                      <ChevronLeft className="size-3.5" strokeWidth={1.6} />
                    </Button>
                    <Button
                      variant="secondary"
                      size="xs"
                      disabled={!rowsData?.hasMore || rowsLoading}
                      onClick={() => setOffset((o) => o + PAGE_SIZE)}
                      aria-label="Next page"
                    >
                      <ChevronRight className="size-3.5" strokeWidth={1.6} />
                    </Button>
                  </div>
                </div>
              </div>

              {/* Data grid */}
              {rowsError ? (
                <div className="p-6 font-mono text-[12px] text-danger">{rowsError}</div>
              ) : rowsLoading && !rowsData ? (
                <div className="space-y-2 p-4">
                  {[0, 1, 2, 3, 4, 5].map((i) => (
                    <Skeleton key={i} className="h-8" />
                  ))}
                </div>
              ) : rowsData ? (
                <div className="max-h-[540px] flex-1 overflow-auto">
                  <table className="min-w-full text-left">
                    <thead className="sticky top-0 z-10 bg-canvas">
                      <tr>
                        {rowsData.columns.map((col) => {
                          const sorted = sortBy === col.name
                          return (
                            <th
                              key={col.name}
                              scope="col"
                              className="border-b border-hairline px-3 py-2.5 whitespace-nowrap"
                            >
                              <button
                                type="button"
                                onClick={() => handleSort(col.name)}
                                className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.06em] text-ink-muted transition-colors hover:text-ink"
                              >
                                {col.isPrimaryKey && (
                                  <KeyRound className="size-3 text-ink" strokeWidth={1.7} />
                                )}
                                <span>{col.name}</span>
                                <span className="text-[10px] lowercase tracking-normal text-ink-subtle">
                                  {col.udtName}
                                </span>
                                {sorted &&
                                  (sortDir === "asc" ? (
                                    <ArrowUp className="size-3 text-ink" />
                                  ) : (
                                    <ArrowDown className="size-3 text-ink" />
                                  ))}
                              </button>
                            </th>
                          )
                        })}
                        {canWrite && hasPk && (
                          <th
                            scope="col"
                            className="w-16 border-b border-hairline px-3 py-2.5 text-right font-mono text-[11px] uppercase tracking-[0.06em] text-ink-muted"
                          >
                            Row
                          </th>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {rowsData.rows.map((row, idx) => (
                        <tr
                          key={idx}
                          onClick={() => setEditingRow(row)}
                          className="cursor-pointer transition-colors hover:bg-subtle/70"
                        >
                          {rowsData.columns.map((col) => {
                            const val = row[col.name]
                            const isNull = val === null || val === undefined
                            return (
                              <td
                                key={col.name}
                                className="max-w-[260px] truncate border-b border-hairline px-3 py-2 font-mono text-[12px] tabular-nums"
                                title={isNull ? "NULL" : formatCellValue(val)}
                              >
                                {isNull ? (
                                  <span className="text-[11px] italic text-ink-subtle">NULL</span>
                                ) : (
                                  <span className="text-ink">{formatCellValue(val)}</span>
                                )}
                              </td>
                            )
                          })}
                          {canWrite && hasPk && (
                            <td
                              className="border-b border-hairline px-3 py-2 text-right"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                onClick={() => setDeletingRow(row)}
                                aria-label="Delete row"
                                className="inline-flex size-6 items-center justify-center rounded-[4px] text-ink-muted transition-colors hover:bg-danger-bg hover:text-danger"
                              >
                                <Trash2 className="size-3.5" strokeWidth={1.6} />
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}

                      {rowsData.rows.length === 0 && (
                        <tr>
                          <td
                            colSpan={rowsData.columns.length + (canWrite && hasPk ? 1 : 0)}
                            className="px-4 py-12 text-center font-mono text-[12px] text-ink-muted"
                          >
                            {appliedSearch
                              ? `No rows match "${appliedSearch}".`
                              : "This table currently has 0 rows."}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              ) : null}
                </>
              )}
            </>
          )}
        </Card>
      </div>

      {/* Insert Row Modal */}
      {rowsData && activeSummary && (
        <RowFormModal
          open={insertOpen}
          mode="insert"
          columns={rowsData.columns}
          initialRow={null}
          readOnly={!canWrite}
          tableName={fullTableName}
          onClose={() => setInsertOpen(false)}
          onSubmit={async (values) => {
            await api.db.insertRow(connection.id, activeSummary.schema, activeSummary.name, values)
            toast.success("Row inserted")
            setReloadRowsTick((t) => t + 1)
          }}
        />
      )}

      {/* Inspect / Edit Row Modal */}
      {rowsData && activeSummary && (
        <RowFormModal
          open={Boolean(editingRow)}
          mode="edit"
          columns={rowsData.columns}
          initialRow={editingRow}
          readOnly={!canWrite || !hasPk}
          tableName={fullTableName}
          onClose={() => setEditingRow(null)}
          onSubmit={async (values) => {
            if (!editingRow) return
            const primaryKey: Record<string, unknown> = {}
            for (const pk of rowsData.primaryKeys) {
              primaryKey[pk] = editingRow[pk]
            }
            await api.db.updateRow(
              connection.id,
              activeSummary.schema,
              activeSummary.name,
              primaryKey,
              values,
            )
            toast.success("Row updated")
            setReloadRowsTick((t) => t + 1)
          }}
        />
      )}

      {/* Delete Row Confirmation */}
      {activeSummary && rowsData && (
        <ConfirmDestructiveDialog
          open={Boolean(deletingRow)}
          onClose={() => setDeletingRow(null)}
          title={`Delete row from ${fullTableName}`}
          description="This permanently removes the selected record from PostgreSQL. This cannot be undone."
          expectedText={fullTableName}
          confirmLabel="Delete row"
          onConfirm={async () => {
            if (!deletingRow) return
            const primaryKey: Record<string, unknown> = {}
            for (const pk of rowsData.primaryKeys) {
              primaryKey[pk] = deletingRow[pk]
            }
            await api.db.deleteRow(
              connection.id,
              activeSummary.schema,
              activeSummary.name,
              primaryKey,
              fullTableName,
            )
            toast.success("Row deleted")
            setDeletingRow(null)
            setReloadRowsTick((t) => t + 1)
          }}
        />
      )}

      {/* Truncate Table Confirmation */}
      {activeSummary && (
        <ConfirmDestructiveDialog
          open={truncateOpen}
          onClose={() => setTruncateOpen(false)}
          title={`Truncate ${fullTableName}`}
          description={`TRUNCATE TABLE removes every row in ${fullTableName} immediately.`}
          expectedText={fullTableName}
          confirmLabel="Truncate table"
          onConfirm={async () => {
            await api.db.truncateTable(
              connection.id,
              activeSummary.schema,
              activeSummary.name,
              fullTableName,
            )
            toast.success(`Truncated ${fullTableName}`)
            setReloadTablesTick((t) => t + 1)
            setReloadRowsTick((t) => t + 1)
          }}
        />
      )}

      {/* Drop Table Confirmation */}
      {activeSummary && (
        <ConfirmDestructiveDialog
          open={dropOpen}
          onClose={() => setDropOpen(false)}
          title={`Drop ${fullTableName}`}
          description={`DROP TABLE permanently deletes ${fullTableName}, its indexes, and all data.`}
          expectedText={fullTableName}
          confirmLabel="Drop table"
          onConfirm={async () => {
            await api.db.dropTable(
              connection.id,
              activeSummary.schema,
              activeSummary.name,
              fullTableName,
            )
            toast.success(`Dropped ${fullTableName}`)
            setSearchParams({})
            setReloadTablesTick((t) => t + 1)
          }}
        />
      )}

      {/* Create Table Modal */}
      <CreateTableModal
        open={createTableOpen}
        onClose={() => setCreateTableOpen(false)}
        onSubmit={async (payload) => {
          const res = await api.db.createTable(connection.id, payload)
          toast.success(`Created table ${res.schema}.${res.table}`)
          setReloadTablesTick((t) => t + 1)
          setSearchParams({ schema: res.schema, table: res.table })
        }}
      />
    </div>
  )
}

const COLUMN_TYPES = [
  "bigserial",
  "serial",
  "uuid",
  "text",
  "varchar(255)",
  "integer",
  "bigint",
  "numeric",
  "boolean",
  "jsonb",
  "timestamptz",
  "date",
]

function CreateTableModal({
  open,
  onClose,
  onSubmit,
}: {
  open: boolean
  onClose: () => void
  onSubmit: (payload: {
    schema: string
    name: string
    columns: CreateTableColumnInput[]
  }) => Promise<void>
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      eyebrow="CREATE TABLE"
      title="New PostgreSQL table"
      className="max-w-[680px]"
    >
      <CreateTableForm onClose={onClose} onSubmit={onSubmit} />
    </Modal>
  )
}

function CreateTableForm({
  onClose,
  onSubmit,
}: {
  onClose: () => void
  onSubmit: (payload: {
    schema: string
    name: string
    columns: CreateTableColumnInput[]
  }) => Promise<void>
}) {
  const [schema, setSchema] = useState("public")
  const [tableName, setTableName] = useState("")
  const [columns, setColumns] = useState<CreateTableColumnInput[]>([
    { name: "id", type: "bigserial", primaryKey: true, nullable: false, defaultExpr: "none" },
    { name: "name", type: "text", primaryKey: false, nullable: false, defaultExpr: "none" },
    { name: "created_at", type: "timestamptz", primaryKey: false, nullable: false, defaultExpr: "now()" },
  ])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function updateCol(idx: number, patch: Partial<CreateTableColumnInput>) {
    setColumns((prev) => prev.map((c, i) => (i === idx ? { ...c, ...patch } : c)))
  }

  function addCol() {
    setColumns((prev) => [
      ...prev,
      { name: "", type: "text", primaryKey: false, nullable: true, defaultExpr: "none" },
    ])
  }

  function removeCol(idx: number) {
    setColumns((prev) => prev.filter((_, i) => i !== idx))
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (!tableName.trim()) {
      setError("Table name is required.")
      return
    }
    const cleanCols = columns.filter((c) => c.name.trim())
    if (cleanCols.length === 0) {
      setError("Add at least one column.")
      return
    }
    setSaving(true)
    try {
      await onSubmit({
        schema: schema.trim() || "public",
        name: tableName.trim(),
        columns: cleanCols.map((c) => ({ ...c, name: c.name.trim() })),
      })
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create table.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-[140px_minmax(0,1fr)]">
        <div className="space-y-1">
          <Label htmlFor="new-table-schema">Schema</Label>
          <Input
            id="new-table-schema"
            value={schema}
            onChange={(e) => setSchema(e.target.value)}
            className="font-mono text-[12px]"
            required
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="new-table-name">Table Name</Label>
          <Input
            id="new-table-name"
            value={tableName}
            onChange={(e) => setTableName(e.target.value)}
            placeholder="users"
            className="font-mono text-[12px]"
            required
          />
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label>Columns</Label>
          <Button variant="secondary" size="xs" onClick={addCol}>
            <Plus className="size-3" />
            <span>Add column</span>
          </Button>
        </div>

        <div className="max-h-[280px] space-y-2 overflow-y-auto pr-1">
          {columns.map((col, idx) => (
            <div
              key={idx}
              className="grid grid-cols-[minmax(0,1fr)_125px_125px_auto_auto_auto] items-center gap-2 rounded-[6px] border border-hairline bg-canvas p-2"
            >
              <Input
                value={col.name}
                onChange={(e) => updateCol(idx, { name: e.target.value })}
                placeholder="column_name"
                className="h-8 font-mono text-[12px]"
                required
              />
              <select
                value={col.type}
                onChange={(e) => updateCol(idx, { type: e.target.value })}
                aria-label="Column type"
                className="ghost-ring h-8 rounded-[6px] bg-card px-2 font-mono text-[11px] text-ink"
              >
                {COLUMN_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
              <select
                value={col.defaultExpr}
                onChange={(e) =>
                  updateCol(idx, {
                    defaultExpr: e.target.value as CreateTableColumnInput["defaultExpr"],
                  })
                }
                aria-label="Default value"
                className="ghost-ring h-8 rounded-[6px] bg-card px-2 font-mono text-[11px] text-ink"
              >
                <option value="none">no default</option>
                <option value="now()">now()</option>
                <option value="gen_random_uuid()">gen_random_uuid()</option>
                <option value="true">true</option>
                <option value="false">false</option>
                <option value="0">0</option>
              </select>
              <label className="flex items-center gap-1 font-mono text-[10px] text-ink-muted">
                <input
                  type="checkbox"
                  checked={col.primaryKey}
                  onChange={(e) =>
                    updateCol(idx, {
                      primaryKey: e.target.checked,
                      nullable: e.target.checked ? false : col.nullable,
                    })
                  }
                />
                PK
              </label>
              <label className="flex items-center gap-1 font-mono text-[10px] text-ink-muted">
                <input
                  type="checkbox"
                  checked={col.nullable}
                  disabled={col.primaryKey}
                  onChange={(e) => updateCol(idx, { nullable: e.target.checked })}
                />
                NULL
              </label>
              <button
                type="button"
                onClick={() => removeCol(idx)}
                disabled={columns.length <= 1}
                aria-label="Remove column"
                className="flex size-7 items-center justify-center rounded-[4px] text-ink-muted hover:bg-danger-bg hover:text-danger disabled:opacity-30"
              >
                <Trash2 className="size-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {error && (
        <p role="alert" className="font-mono text-[12px] text-danger">
          {error}
        </p>
      )}

      <div className="flex items-center justify-end gap-2 border-t border-hairline pt-4">
        <Button variant="secondary" size="sm" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" size="sm" disabled={saving}>
          {saving ? "Creating…" : "Create table"}
        </Button>
      </div>
    </form>
  )
}

function RowFormModal({
  open,
  mode,
  columns,
  initialRow,
  readOnly,
  tableName,
  onClose,
  onSubmit,
}: {
  open: boolean
  mode: "insert" | "edit"
  columns: ColumnMeta[]
  initialRow: Record<string, unknown> | null
  readOnly: boolean
  tableName: string
  onClose: () => void
  onSubmit: (values: Record<string, unknown>) => Promise<void>
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      eyebrow={mode === "insert" ? `INSERT INTO ${tableName}` : readOnly ? `INSPECT ROW · ${tableName}` : `EDIT ROW · ${tableName}`}
      title={mode === "insert" ? "New record" : readOnly ? "Record details" : "Edit record"}
      className="max-w-[580px]"
    >
      <RowFormBody
        key={`${mode}-${tableName}-${JSON.stringify(initialRow)}`}
        mode={mode}
        columns={columns}
        initialRow={initialRow}
        readOnly={readOnly}
        onClose={onClose}
        onSubmit={onSubmit}
      />
    </Modal>
  )
}

function RowFormBody({
  mode,
  columns,
  initialRow,
  readOnly,
  onClose,
  onSubmit,
}: {
  mode: "insert" | "edit"
  columns: ColumnMeta[]
  initialRow: Record<string, unknown> | null
  readOnly: boolean
  onClose: () => void
  onSubmit: (values: Record<string, unknown>) => Promise<void>
}) {
  const [draft, setDraft] = useState<Record<string, string>>(() => {
    const out: Record<string, string> = {}
    for (const col of columns) {
      if (mode === "edit" && initialRow) {
        const raw = initialRow[col.name]
        out[col.name] = raw === null || raw === undefined ? "" : formatCellValue(raw)
      } else {
        out[col.name] = ""
      }
    }
    return out
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (readOnly) {
      onClose()
      return
    }
    setSaving(true)
    setError(null)
    try {
      const payload: Record<string, unknown> = {}
      for (const col of columns) {
        const val = draft[col.name]
        if (mode === "insert") {
          if (val !== "") payload[col.name] = val
        } else {
          const orig = initialRow?.[col.name]
          const origStr = orig === null || orig === undefined ? "" : formatCellValue(orig)
          if (val !== origStr) {
            payload[col.name] = val === "" && col.isNullable ? "__NULL__" : val
          }
        }
      }
      if (mode === "edit" && Object.keys(payload).length === 0) {
        onClose()
        return
      }
      await onSubmit(payload)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save record.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="max-h-[420px] space-y-3 overflow-y-auto pr-1">
        {columns.map((col) => (
          <div key={col.name} className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor={`field-${col.name}`}>
                {col.name}
                {col.isPrimaryKey ? " (PK)" : ""}
              </Label>
              <span className="font-mono text-[10px] text-ink-subtle">
                {col.udtName}
                {col.isNullable ? " · nullable" : ""}
              </span>
            </div>
            <Input
              id={`field-${col.name}`}
              value={draft[col.name] ?? ""}
              onChange={(e) => setDraft((prev) => ({ ...prev, [col.name]: e.target.value }))}
              placeholder={
                col.defaultValue
                  ? `default: ${col.defaultValue}`
                  : col.isNullable
                    ? "NULL"
                    : ""
              }
              disabled={readOnly}
              className="font-mono text-[12px]"
            />
          </div>
        ))}
      </div>

      {error && (
        <p role="alert" className="font-mono text-[12px] text-danger">
          {error}
        </p>
      )}

      <div className="flex items-center justify-end gap-2 border-t border-hairline pt-4">
        <Button variant="secondary" size="sm" onClick={onClose}>
          {readOnly ? "Close" : "Cancel"}
        </Button>
        {!readOnly && (
          <Button type="submit" variant="primary" size="sm" disabled={saving}>
            {saving ? "Saving…" : mode === "insert" ? "Insert row" : "Save changes"}
          </Button>
        )}
      </div>
    </form>
  )
}
