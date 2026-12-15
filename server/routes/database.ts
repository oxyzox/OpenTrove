import { Router, type Request, type Response } from "express"
import format from "pg-format"
import type { PoolClient } from "pg"
import { z } from "zod"
import {
  appendQueryHistory,
  createSavedSnippet,
  deleteSavedSnippet,
  listQueryHistory,
  listSavedSnippets,
  listStorageSnapshots,
  recordStorageSnapshot,
} from "../db.js"
import { formatPgError, withPgClient } from "../pg-manager.js"

export const databaseRouter = Router({ mergeParams: true })

function getConnId(req: Request): string {
  return String((req.params as Record<string, string>).id ?? "")
}

interface ColumnMeta {
  name: string
  dataType: string
  udtName: string
  isNullable: boolean
  defaultValue: string | null
  isPrimaryKey: boolean
}

function handlePgError(res: Response, err: unknown) {
  const error = err as { status?: number; message?: string; code?: string; detail?: string }
  const status = error.status ?? 400
  const message = formatPgError(err)
  res.status(status).json({
    error: message,
    code: error.code ?? null,
  })
}

async function getValidatedTableColumns(
  client: PoolClient,
  schema: string,
  table: string,
): Promise<ColumnMeta[]> {
  const colRes = await client.query<{
    column_name: string
    data_type: string
    udt_name: string
    is_nullable: string
    column_default: string | null
  }>(
    `SELECT column_name, data_type, udt_name, is_nullable, column_default
     FROM information_schema.columns
     WHERE table_schema = $1 AND table_name = $2
     ORDER BY ordinal_position ASC`,
    [schema, table],
  )

  if (colRes.rows.length === 0) {
    const err = new Error(`Table "${schema}.${table}" was not found.`) as Error & {
      status?: number
    }
    err.status = 404
    throw err
  }

  const pkRes = await client.query<{ attname: string }>(
    `SELECT a.attname
     FROM pg_index i
     JOIN pg_class c ON c.oid = i.indrelid
     JOIN pg_namespace n ON n.oid = c.relnamespace
     JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = ANY(i.indkey)
     WHERE i.indisprimary AND n.nspname = $1 AND c.relname = $2`,
    [schema, table],
  )

  const pkSet = new Set(pkRes.rows.map((r) => r.attname))

  return colRes.rows.map((row) => ({
    name: row.column_name,
    dataType: row.data_type,
    udtName: row.udt_name,
    isNullable: row.is_nullable === "YES",
    defaultValue: row.column_default,
    isPrimaryKey: pkSet.has(row.column_name),
  }))
}

function serializeCell(value: unknown): unknown {
  if (value === null || value === undefined) return null
  if (Buffer.isBuffer(value)) {
    const preview = value.subarray(0, 32).toString("hex")
    return `\\x${preview}${value.length > 32 ? `… (${value.length} bytes)` : ""}`
  }
  return value
}

function serializeRows(rows: Array<Record<string, unknown>>) {
  return rows.map((row) => {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(row)) {
      out[k] = serializeCell(v)
    }
    return out
  })
}

const DESTRUCTIVE_SQL_REGEX = /\b(DROP\s+(TABLE|SCHEMA|DATABASE|INDEX)|TRUNCATE\s+|DELETE\s+FROM\b)/i

/**
 * GET /api/connections/:id/overview
 */
databaseRouter.get("/overview", async (req, res) => {
  const connectionId = getConnId(req)
  try {
    const overview = await withPgClient(
      connectionId,
      { enforceReadOnlyTx: true },
      async (client, record) => {
        const [metaRes, connRes, dbStatRes, tablesRes, extRes, schemaRes] = await Promise.all([
          client.query<{
            version: string
            size_bytes: string
            uptime_seconds: string
            table_count: string
          }>(`
            SELECT
              version() AS version,
              pg_database_size(current_database())::bigint AS size_bytes,
              EXTRACT(EPOCH FROM (now() - pg_postmaster_start_time()))::bigint AS uptime_seconds,
              (
                SELECT COUNT(*)::bigint
                FROM pg_class c
                JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE c.relkind IN ('r', 'p')
                  AND n.nspname NOT IN ('pg_catalog', 'information_schema')
                  AND n.nspname NOT LIKE 'pg_toast%'
              ) AS table_count
          `),
          client.query<{ active: string; total: string; max_conn: string }>(`
            SELECT
              COUNT(*) FILTER (WHERE state = 'active')::bigint AS active,
              COUNT(*)::bigint AS total,
              (SELECT setting::bigint FROM pg_settings WHERE name = 'max_connections') AS max_conn
            FROM pg_stat_activity
            WHERE datname = current_database()
          `),
          client.query<{
            hit_ratio: string | null
            xact_commit: string
            xact_rollback: string
            deadlocks: string
            tup_inserted: string
            tup_updated: string
            tup_deleted: string
          }>(`
            SELECT
              CASE
                WHEN (blks_hit + blks_read) = 0 THEN 100
                ELSE ROUND((blks_hit::numeric / (blks_hit + blks_read)) * 100, 2)
              END AS hit_ratio,
              COALESCE(xact_commit, 0)::bigint AS xact_commit,
              COALESCE(xact_rollback, 0)::bigint AS xact_rollback,
              COALESCE(deadlocks, 0)::bigint AS deadlocks,
              COALESCE(tup_inserted, 0)::bigint AS tup_inserted,
              COALESCE(tup_updated, 0)::bigint AS tup_updated,
              COALESCE(tup_deleted, 0)::bigint AS tup_deleted
            FROM pg_stat_database
            WHERE datname = current_database()
          `),
          client.query<{
            schema: string
            name: string
            row_estimate: string
            total_bytes: string
            index_bytes: string
          }>(`
            SELECT
              n.nspname AS schema,
              c.relname AS name,
              GREATEST(c.reltuples, 0)::bigint AS row_estimate,
              pg_total_relation_size(c.oid)::bigint AS total_bytes,
              pg_indexes_size(c.oid)::bigint AS index_bytes
            FROM pg_class c
            JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE c.relkind IN ('r', 'p')
              AND n.nspname NOT IN ('pg_catalog', 'information_schema')
              AND n.nspname NOT LIKE 'pg_toast%'
            ORDER BY pg_total_relation_size(c.oid) DESC
            LIMIT 6
          `),
          client
            .query<{ name: string; version: string }>(
              "SELECT extname AS name, extversion AS version FROM pg_extension ORDER BY extname ASC LIMIT 24",
            )
            .catch(() => ({ rows: [] as Array<{ name: string; version: string }> })),
          client.query<{ name: string; table_count: string; total_bytes: string }>(`
            SELECT
              n.nspname AS name,
              COUNT(c.oid)::bigint AS table_count,
              COALESCE(SUM(pg_total_relation_size(c.oid)), 0)::bigint AS total_bytes
            FROM pg_namespace n
            LEFT JOIN pg_class c ON c.relnamespace = n.oid AND c.relkind IN ('r', 'p')
            WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
              AND n.nspname NOT LIKE 'pg_toast%'
              AND n.nspname NOT LIKE 'pg_temp%'
            GROUP BY n.nspname
            ORDER BY total_bytes DESC, n.nspname ASC
            LIMIT 12
          `),
        ])

        const sizeBytes = Number(metaRes.rows[0]?.size_bytes ?? 0)
        if (sizeBytes > 0) {
          recordStorageSnapshot(connectionId, sizeBytes)
        }

        const snapshots = listStorageSnapshots(connectionId, 48)
        const fullVersion = metaRes.rows[0]?.version ?? "PostgreSQL"
        const versionMatch = fullVersion.match(/PostgreSQL\s+[\d.]+/i)
        const shortVersion = versionMatch
          ? versionMatch[0]
          : fullVersion.split(",")[0]?.trim() || "PostgreSQL"

        return {
          server: {
            id: record.id,
            name: record.name,
            host: record.host,
            port: record.port,
            database: record.database_name,
            username: record.username,
            sslMode: record.ssl_mode,
            readOnly: record.read_only === 1,
            version: shortVersion,
            fullVersion,
          },
          stats: {
            databaseSizeBytes: sizeBytes,
            tableCount: Number(metaRes.rows[0]?.table_count ?? 0),
            activeConnections: Number(connRes.rows[0]?.active ?? 0),
            totalConnections: Number(connRes.rows[0]?.total ?? 0),
            maxConnections: Number(connRes.rows[0]?.max_conn ?? 100),
            cacheHitRatio: Number(dbStatRes.rows[0]?.hit_ratio ?? 100),
            uptimeSeconds: Math.max(0, Number(metaRes.rows[0]?.uptime_seconds ?? 0)),
          },
          transactions: {
            commits: Number(dbStatRes.rows[0]?.xact_commit ?? 0),
            rollbacks: Number(dbStatRes.rows[0]?.xact_rollback ?? 0),
            deadlocks: Number(dbStatRes.rows[0]?.deadlocks ?? 0),
            rowsInserted: Number(dbStatRes.rows[0]?.tup_inserted ?? 0),
            rowsUpdated: Number(dbStatRes.rows[0]?.tup_updated ?? 0),
            rowsDeleted: Number(dbStatRes.rows[0]?.tup_deleted ?? 0),
          },
          extensions: extRes.rows,
          schemas: schemaRes.rows.map((s) => ({
            name: s.name,
            tableCount: Number(s.table_count),
            totalBytes: Number(s.total_bytes),
          })),
          largestTables: tablesRes.rows.map((r) => ({
            schema: r.schema,
            name: r.name,
            rowEstimate: Number(r.row_estimate),
            totalBytes: Number(r.total_bytes),
            indexBytes: Number(r.index_bytes),
          })),
          storageHistory: snapshots,
        }
      },
    )

    res.json(overview)
  } catch (err) {
    handlePgError(res, err)
  }
})

/**
 * GET /api/connections/:id/tables
 */
databaseRouter.get("/tables", async (req, res) => {
  const connectionId = getConnId(req)
  try {
    const tables = await withPgClient(
      connectionId,
      { enforceReadOnlyTx: true },
      async (client) => {
        const result = await client.query<{
          schema: string
          name: string
          row_estimate: string
          total_bytes: string
          table_bytes: string
          index_bytes: string
          last_analyzed_at: string | null
          primary_keys: string[] | null
        }>(`
          SELECT
            n.nspname AS schema,
            c.relname AS name,
            GREATEST(c.reltuples, 0)::bigint AS row_estimate,
            pg_total_relation_size(c.oid)::bigint AS total_bytes,
            pg_table_size(c.oid)::bigint AS table_bytes,
            pg_indexes_size(c.oid)::bigint AS index_bytes,
            COALESCE(s.last_analyze, s.last_autoanalyze)::text AS last_analyzed_at,
            (
              SELECT array_agg(a.attname ORDER BY array_position(i.indkey, a.attnum))
              FROM pg_index i
              JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = ANY(i.indkey)
              WHERE i.indrelid = c.oid AND i.indisprimary
            ) AS primary_keys
          FROM pg_class c
          JOIN pg_namespace n ON n.oid = c.relnamespace
          LEFT JOIN pg_stat_user_tables s ON s.relid = c.oid
          WHERE c.relkind IN ('r', 'p')
            AND n.nspname NOT IN ('pg_catalog', 'information_schema')
            AND n.nspname NOT LIKE 'pg_toast%'
          ORDER BY pg_total_relation_size(c.oid) DESC, n.nspname ASC, c.relname ASC
        `)

        return result.rows.map((r) => ({
          schema: r.schema,
          name: r.name,
          rowEstimate: Number(r.row_estimate),
          totalBytes: Number(r.total_bytes),
          tableBytes: Number(r.table_bytes),
          indexBytes: Number(r.index_bytes),
          lastAnalyzedAt: r.last_analyzed_at,
          primaryKeys: r.primary_keys ?? [],
        }))
      },
    )

    res.json({ tables })
  } catch (err) {
    handlePgError(res, err)
  }
})

const ALLOWED_COLUMN_TYPES = new Set([
  "serial",
  "bigserial",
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
])

const createTableSchema = z.object({
  schema: z.string().trim().min(1).max(63).default("public"),
  name: z
    .string()
    .trim()
    .min(1, "Table name is required")
    .max(63)
    .regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/, "Use letters, numbers, and underscores only"),
  columns: z
    .array(
      z.object({
        name: z
          .string()
          .trim()
          .min(1)
          .max(63)
          .regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/, "Invalid column name"),
        type: z.string().refine((v) => ALLOWED_COLUMN_TYPES.has(v), "Unsupported column type"),
        primaryKey: z.boolean().default(false),
        nullable: z.boolean().default(true),
        defaultExpr: z.enum(["none", "now()", "gen_random_uuid()", "true", "false", "0"]).default("none"),
      }),
    )
    .min(1, "Add at least one column"),
})

/**
 * POST /api/connections/:id/tables (Create Table)
 */
databaseRouter.post("/tables", async (req, res) => {
  const connectionId = getConnId(req)
  const parsed = createTableSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid table definition." })
    return
  }

  try {
    await withPgClient(connectionId, {}, async (client, record) => {
      if (record.read_only === 1) {
        const err = new Error("Connection is in read-only mode.") as Error & { status?: number }
        err.status = 403
        throw err
      }

      const { schema, name, columns } = parsed.data
      const pkCols = columns.filter((c) => c.primaryKey).map((c) => c.name)

      const colDefs = columns.map((col) => {
        const parts: string[] = [format("%I", col.name), col.type]
        if (!col.nullable || col.primaryKey) parts.push("NOT NULL")
        if (col.defaultExpr !== "none" && col.type !== "serial" && col.type !== "bigserial") {
          parts.push(`DEFAULT ${col.defaultExpr}`)
        }
        return parts.join(" ")
      })

      if (pkCols.length > 0) {
        const pkList = pkCols.map((c) => format("%I", c)).join(", ")
        colDefs.push(`PRIMARY KEY (${pkList})`)
      }

      const sql = format("CREATE TABLE %I.%I (\n  " + colDefs.join(",\n  ") + "\n)", schema, name)
      await client.query(sql)
    })

    res.status(201).json({
      ok: true,
      schema: parsed.data.schema,
      table: parsed.data.name,
    })
  } catch (err) {
    handlePgError(res, err)
  }
})

/**
 * GET /api/connections/:id/tables/:schema/:table/rows
 */
databaseRouter.get("/tables/:schema/:table/rows", async (req, res) => {
  const connectionId = getConnId(req)
  const schema = String(req.params.schema)
  const table = String(req.params.table)

  const limit = Math.max(1, Math.min(200, Number(req.query.limit) || 50))
  const offset = Math.max(0, Number(req.query.offset) || 0)
  const search = typeof req.query.search === "string" ? req.query.search.trim() : ""
  const sortBy = typeof req.query.sortBy === "string" ? req.query.sortBy : ""
  const sortDir = req.query.sortDir === "desc" ? "DESC" : "ASC"

  try {
    const data = await withPgClient(
      connectionId,
      { enforceReadOnlyTx: true },
      async (client) => {
        const columns = await getValidatedTableColumns(client, schema, table)
        const columnNames = new Set(columns.map((c) => c.name))
        const pkColumns = columns.filter((c) => c.isPrimaryKey).map((c) => c.name)

        const params: unknown[] = []
        let whereClause = ""
        if (search) {
          params.push(`%${search}%`)
          const comparisons = columns
            .slice(0, 24)
            .map((col) => format("CAST(%I AS TEXT) ILIKE $1", col.name))
          whereClause = `WHERE ${comparisons.join(" OR ")}`
        }

        const orderColumn = columnNames.has(sortBy)
          ? sortBy
          : pkColumns[0] ?? columns[0]?.name

        const orderClause = orderColumn
          ? format(`ORDER BY %I ${sortDir}`, orderColumn)
          : ""

        params.push(limit + 1, offset)
        const limitIdx = params.length - 1
        const offsetIdx = params.length

        const sql = format(
          `SELECT * FROM %I.%I ${whereClause} ${orderClause} LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
          schema,
          table,
        )

        const start = Date.now()
        const result = await client.query<Record<string, unknown>>(sql, params)
        const durationMs = Date.now() - start

        const hasMore = result.rows.length > limit
        const rows = serializeRows(hasMore ? result.rows.slice(0, limit) : result.rows)

        return {
          schema,
          table,
          columns,
          primaryKeys: pkColumns,
          rows,
          limit,
          offset,
          hasMore,
          durationMs,
        }
      },
    )

    res.json(data)
  } catch (err) {
    handlePgError(res, err)
  }
})

/**
 * POST /api/connections/:id/tables/:schema/:table/rows (Insert row)
 */
databaseRouter.post("/tables/:schema/:table/rows", async (req, res) => {
  const connectionId = getConnId(req)
  const schema = String(req.params.schema)
  const table = String(req.params.table)

  const body = z.object({ values: z.record(z.string(), z.unknown()) }).safeParse(req.body)
  if (!body.success) {
    res.status(400).json({ error: "Expected { values: Record<string, unknown> }." })
    return
  }

  try {
    const inserted = await withPgClient(connectionId, {}, async (client, record) => {
      if (record.read_only === 1) {
        const err = new Error("Connection is in read-only mode.") as Error & { status?: number }
        err.status = 403
        throw err
      }

      const columns = await getValidatedTableColumns(client, schema, table)
      const validSet = new Set(columns.map((c) => c.name))

      const entries = Object.entries(body.data.values).filter(
        ([k, v]) => validSet.has(k) && v !== undefined && v !== "",
      )

      if (entries.length === 0) {
        const sql = format("INSERT INTO %I.%I DEFAULT VALUES RETURNING *", schema, table)
        const r = await client.query<Record<string, unknown>>(sql)
        return serializeRows(r.rows)[0] ?? null
      }

      const colSql = entries.map(([k]) => format("%I", k)).join(", ")
      const placeholders = entries.map((_, i) => `$${i + 1}`).join(", ")
      const values = entries.map(([, v]) => (v === "__NULL__" ? null : v))

      const sql = format(
        `INSERT INTO %I.%I (${colSql}) VALUES (${placeholders}) RETURNING *`,
        schema,
        table,
      )
      const r = await client.query<Record<string, unknown>>(sql, values)
      return serializeRows(r.rows)[0] ?? null
    })

    res.status(201).json({ row: inserted })
  } catch (err) {
    handlePgError(res, err)
  }
})

/**
 * PATCH /api/connections/:id/tables/:schema/:table/rows (Update row by PK)
 */
databaseRouter.patch("/tables/:schema/:table/rows", async (req, res) => {
  const connectionId = getConnId(req)
  const schema = String(req.params.schema)
  const table = String(req.params.table)

  const parsed = z
    .object({
      primaryKey: z.record(z.string(), z.unknown()),
      values: z.record(z.string(), z.unknown()),
    })
    .safeParse(req.body)

  if (!parsed.success) {
    res.status(400).json({ error: "Expected primaryKey and values objects." })
    return
  }

  try {
    const updated = await withPgClient(connectionId, {}, async (client, record) => {
      if (record.read_only === 1) {
        const err = new Error("Connection is in read-only mode.") as Error & { status?: number }
        err.status = 403
        throw err
      }

      const columns = await getValidatedTableColumns(client, schema, table)
      const validSet = new Set(columns.map((c) => c.name))
      const pkCols = columns.filter((c) => c.isPrimaryKey).map((c) => c.name)

      if (pkCols.length === 0) {
        const err = new Error("Tables without a primary key cannot be edited inline.") as Error & {
          status?: number
        }
        err.status = 400
        throw err
      }

      const updates = Object.entries(parsed.data.values).filter(([k]) => validSet.has(k))
      if (updates.length === 0) {
        const err = new Error("No valid columns provided to update.") as Error & { status?: number }
        err.status = 400
        throw err
      }

      const params: unknown[] = []
      const setClauses = updates.map(([col, val]) => {
        params.push(val === "__NULL__" ? null : val)
        return format(`%I = $${params.length}`, col)
      })

      const whereClauses = pkCols.map((pk) => {
        if (!(pk in parsed.data.primaryKey)) {
          throw new Error(`Missing primary key value for "${pk}".`)
        }
        params.push(parsed.data.primaryKey[pk])
        return format(`%I = $${params.length}`, pk)
      })

      const sql = format(
        `UPDATE %I.%I SET ${setClauses.join(", ")} WHERE ${whereClauses.join(" AND ")} RETURNING *`,
        schema,
        table,
      )
      const r = await client.query<Record<string, unknown>>(sql, params)
      if (r.rows.length === 0) {
        const err = new Error("No matching row found to update.") as Error & { status?: number }
        err.status = 404
        throw err
      }
      return serializeRows(r.rows)[0]
    })

    res.json({ row: updated })
  } catch (err) {
    handlePgError(res, err)
  }
})

/**
 * DELETE /api/connections/:id/tables/:schema/:table/rows (Delete row by PK)
 */
databaseRouter.delete("/tables/:schema/:table/rows", async (req, res) => {
  const connectionId = getConnId(req)
  const schema = String(req.params.schema)
  const table = String(req.params.table)

  const parsed = z
    .object({
      primaryKey: z.record(z.string(), z.unknown()),
      confirmTable: z.string(),
    })
    .safeParse(req.body)

  if (!parsed.success) {
    res.status(400).json({ error: "Expected primaryKey and confirmTable." })
    return
  }

  if (parsed.data.confirmTable !== `${schema}.${table}` && parsed.data.confirmTable !== table) {
    res.status(400).json({ error: `Confirmation must match "${schema}.${table}".` })
    return
  }

  try {
    const deletedCount = await withPgClient(connectionId, {}, async (client, record) => {
      if (record.read_only === 1) {
        const err = new Error("Connection is in read-only mode.") as Error & { status?: number }
        err.status = 403
        throw err
      }

      const columns = await getValidatedTableColumns(client, schema, table)
      const pkCols = columns.filter((c) => c.isPrimaryKey).map((c) => c.name)
      if (pkCols.length === 0) {
        const err = new Error("Tables without a primary key cannot delete individual rows.") as Error & {
          status?: number
        }
        err.status = 400
        throw err
      }

      const params: unknown[] = []
      const whereClauses = pkCols.map((pk) => {
        if (!(pk in parsed.data.primaryKey)) {
          throw new Error(`Missing primary key value for "${pk}".`)
        }
        params.push(parsed.data.primaryKey[pk])
        return format(`%I = $${params.length}`, pk)
      })

      const sql = format(
        `DELETE FROM %I.%I WHERE ${whereClauses.join(" AND ")}`,
        schema,
        table,
      )
      const r = await client.query(sql, params)
      return r.rowCount ?? 0
    })

    res.json({ deletedCount })
  } catch (err) {
    handlePgError(res, err)
  }
})

/**
 * POST /api/connections/:id/tables/:schema/:table/truncate
 */
databaseRouter.post("/tables/:schema/:table/truncate", async (req, res) => {
  const connectionId = getConnId(req)
  const schema = String(req.params.schema)
  const table = String(req.params.table)

  const parsed = z.object({ confirmName: z.string() }).safeParse(req.body)
  const expected = `${schema}.${table}`
  if (!parsed.success || parsed.data.confirmName !== expected) {
    res.status(400).json({ error: `Type "${expected}" to confirm TRUNCATE.` })
    return
  }

  try {
    await withPgClient(connectionId, {}, async (client, record) => {
      if (record.read_only === 1) {
        const err = new Error("Connection is in read-only mode.") as Error & { status?: number }
        err.status = 403
        throw err
      }
      await getValidatedTableColumns(client, schema, table)
      await client.query(format("TRUNCATE TABLE %I.%I", schema, table))
    })
    res.json({ ok: true })
  } catch (err) {
    handlePgError(res, err)
  }
})

/**
 * DELETE /api/connections/:id/tables/:schema/:table (DROP TABLE)
 */
databaseRouter.delete("/tables/:schema/:table", async (req, res) => {
  const connectionId = getConnId(req)
  const schema = String(req.params.schema)
  const table = String(req.params.table)

  const parsed = z.object({ confirmName: z.string() }).safeParse(req.body)
  const expected = `${schema}.${table}`
  if (!parsed.success || parsed.data.confirmName !== expected) {
    res.status(400).json({ error: `Type "${expected}" to confirm DROP TABLE.` })
    return
  }

  try {
    await withPgClient(connectionId, {}, async (client, record) => {
      if (record.read_only === 1) {
        const err = new Error("Connection is in read-only mode.") as Error & { status?: number }
        err.status = 403
        throw err
      }
      await getValidatedTableColumns(client, schema, table)
      await client.query(format("DROP TABLE %I.%I", schema, table))
    })
    res.json({ ok: true })
  } catch (err) {
    handlePgError(res, err)
  }
})

/**
 * POST /api/connections/:id/query
 */
databaseRouter.post("/query", async (req, res) => {
  const connectionId = getConnId(req)
  const parsed = z
    .object({
      sql: z.string().trim().min(1, "SQL statement is required").max(100_000),
      confirmDestructive: z.boolean().optional(),
    })
    .safeParse(req.body)

  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid query." })
    return
  }

  const sql = parsed.data.sql
  const start = Date.now()

  try {
    const out = await withPgClient(
      connectionId,
      { enforceReadOnlyTx: true, statementTimeoutMs: 20_000 },
      async (client, record) => {
        if (
          record.read_only === 0 &&
          DESTRUCTIVE_SQL_REGEX.test(sql) &&
          !parsed.data.confirmDestructive
        ) {
          const err = new Error(
            "Destructive statement detected (DROP, TRUNCATE, or DELETE). Explicit confirmation is required.",
          ) as Error & { status?: number; code?: string }
          err.status = 409
          err.code = "CONFIRM_DESTRUCTIVE"
          throw err
        }

        const raw = await client.query(sql)
        const finalResult = Array.isArray(raw) ? raw[raw.length - 1] : raw
        const durationMs = Date.now() - start
        const columns =
          finalResult.fields?.map((f: { name: string }) => f.name) ?? []
        const maxRows = 1000
        const truncated = (finalResult.rows?.length ?? 0) > maxRows
        const rows = serializeRows((finalResult.rows ?? []).slice(0, maxRows))
        const rowCount = finalResult.rowCount ?? rows.length

        appendQueryHistory({
          connectionId,
          sql,
          durationMs,
          rowCount,
          status: "ok",
        })

        return {
          columns,
          rows,
          rowCount,
          command: finalResult.command ?? "OK",
          durationMs,
          truncated,
        }
      },
    )

    res.json(out)
  } catch (err) {
    const error = err as { status?: number; code?: string; message?: string }
    if (error.code !== "CONFIRM_DESTRUCTIVE") {
      appendQueryHistory({
        connectionId,
        sql,
        durationMs: Date.now() - start,
        rowCount: 0,
        status: "error",
        errorMessage: error.message ?? "Query failed",
      })
    }
    handlePgError(res, err)
  }
})

/**
 * GET /api/connections/:id/tables/:schema/:table/structure
 */
databaseRouter.get("/tables/:schema/:table/structure", async (req, res) => {
  const connectionId = getConnId(req)
  const schema = String(req.params.schema)
  const table = String(req.params.table)

  try {
    const structure = await withPgClient(
      connectionId,
      { enforceReadOnlyTx: true },
      async (client) => {
        const columns = await getValidatedTableColumns(client, schema, table)
        const [idxRes, fkRes] = await Promise.all([
          client.query<{ name: string; definition: string }>(
            `SELECT indexname AS name, indexdef AS definition
             FROM pg_indexes
             WHERE schemaname = $1 AND tablename = $2
             ORDER BY indexname ASC`,
            [schema, table],
          ),
          client.query<{
            constraint_name: string
            column_name: string
            foreign_schema: string
            foreign_table: string
            foreign_column: string
          }>(
            `SELECT
               tc.constraint_name,
               kcu.column_name,
               ccu.table_schema AS foreign_schema,
               ccu.table_name AS foreign_table,
               ccu.column_name AS foreign_column
             FROM information_schema.table_constraints AS tc
             JOIN information_schema.key_column_usage AS kcu
               ON tc.constraint_name = kcu.constraint_name
               AND tc.table_schema = kcu.table_schema
             JOIN information_schema.constraint_column_usage AS ccu
               ON ccu.constraint_name = tc.constraint_name
               AND ccu.table_schema = tc.table_schema
             WHERE tc.constraint_type = 'FOREIGN KEY'
               AND tc.table_schema = $1
               AND tc.table_name = $2`,
            [schema, table],
          ),
        ])

        return {
          schema,
          table,
          columns,
          indexes: idxRes.rows,
          foreignKeys: fkRes.rows.map((f) => ({
            name: f.constraint_name,
            column: f.column_name,
            references: `${f.foreign_schema}.${f.foreign_table}(${f.foreign_column})`,
          })),
        }
      },
    )

    res.json(structure)
  } catch (err) {
    handlePgError(res, err)
  }
})

/**
 * GET /api/connections/:id/schema-graph
 * Returns all user tables, columns, primary keys, and foreign-key edges for the ER canvas.
 */
databaseRouter.get("/schema-graph", async (req, res) => {
  const connectionId = getConnId(req)
  try {
    const graph = await withPgClient(
      connectionId,
      { enforceReadOnlyTx: true },
      async (client) => {
        const [tablesRes, colsRes, pksRes, fksRes] = await Promise.all([
          client.query<{
            schema: string
            name: string
            row_estimate: string
            total_bytes: string
          }>(`
            SELECT
              n.nspname AS schema,
              c.relname AS name,
              GREATEST(c.reltuples, 0)::bigint AS row_estimate,
              pg_total_relation_size(c.oid)::bigint AS total_bytes
            FROM pg_class c
            JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE c.relkind IN ('r', 'p')
              AND n.nspname NOT IN ('pg_catalog', 'information_schema')
              AND n.nspname NOT LIKE 'pg_toast%'
            ORDER BY n.nspname ASC, c.relname ASC
            LIMIT 60
          `),
          client.query<{
            table_schema: string
            table_name: string
            column_name: string
            udt_name: string
            is_nullable: string
            column_default: string | null
          }>(`
            SELECT table_schema, table_name, column_name, udt_name, is_nullable, column_default
            FROM information_schema.columns
            WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
              AND table_schema NOT LIKE 'pg_toast%'
            ORDER BY table_schema, table_name, ordinal_position
          `),
          client.query<{ schema: string; table_name: string; column_name: string }>(`
            SELECT n.nspname AS schema, c.relname AS table_name, a.attname AS column_name
            FROM pg_index i
            JOIN pg_class c ON c.oid = i.indrelid
            JOIN pg_namespace n ON n.oid = c.relnamespace
            JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = ANY(i.indkey)
            WHERE i.indisprimary
              AND n.nspname NOT IN ('pg_catalog', 'information_schema')
          `),
          client.query<{
            constraint_name: string
            from_schema: string
            from_table: string
            from_column: string
            to_schema: string
            to_table: string
            to_column: string
          }>(`
            SELECT
              tc.constraint_name,
              kcu.table_schema AS from_schema,
              kcu.table_name AS from_table,
              kcu.column_name AS from_column,
              ccu.table_schema AS to_schema,
              ccu.table_name AS to_table,
              ccu.column_name AS to_column
            FROM information_schema.table_constraints AS tc
            JOIN information_schema.key_column_usage AS kcu
              ON tc.constraint_name = kcu.constraint_name
              AND tc.table_schema = kcu.table_schema
            JOIN information_schema.constraint_column_usage AS ccu
              ON ccu.constraint_name = tc.constraint_name
              AND ccu.table_schema = tc.table_schema
            WHERE tc.constraint_type = 'FOREIGN KEY'
              AND kcu.table_schema NOT IN ('pg_catalog', 'information_schema')
          `),
        ])

        const pkSet = new Set(
          pksRes.rows.map((r) => `${r.schema}.${r.table_name}.${r.column_name}`),
        )
        const fkColSet = new Set(
          fksRes.rows.map((r) => `${r.from_schema}.${r.from_table}.${r.from_column}`),
        )

        const colsByTable = new Map<
          string,
          Array<{
            name: string
            type: string
            nullable: boolean
            defaultValue: string | null
            isPrimaryKey: boolean
            isForeignKey: boolean
          }>
        >()

        for (const c of colsRes.rows) {
          const key = `${c.table_schema}.${c.table_name}`
          const arr = colsByTable.get(key) ?? []
          arr.push({
            name: c.column_name,
            type: c.udt_name,
            nullable: c.is_nullable === "YES",
            defaultValue: c.column_default,
            isPrimaryKey: pkSet.has(`${key}.${c.column_name}`),
            isForeignKey: fkColSet.has(`${key}.${c.column_name}`),
          })
          colsByTable.set(key, arr)
        }

        const nodes = tablesRes.rows.map((t) => {
          const id = `${t.schema}.${t.name}`
          return {
            id,
            schema: t.schema,
            name: t.name,
            rowEstimate: Number(t.row_estimate),
            totalBytes: Number(t.total_bytes),
            columns: colsByTable.get(id) ?? [],
          }
        })

        const nodeIds = new Set(nodes.map((n) => n.id))
        const edges = fksRes.rows
          .map((f) => ({
            id: `${f.constraint_name}:${f.from_schema}.${f.from_table}.${f.from_column}`,
            constraintName: f.constraint_name,
            from: `${f.from_schema}.${f.from_table}`,
            fromColumn: f.from_column,
            to: `${f.to_schema}.${f.to_table}`,
            toColumn: f.to_column,
          }))
          .filter((e) => nodeIds.has(e.from) && nodeIds.has(e.to))

        return { nodes, edges }
      },
    )

    res.json(graph)
  } catch (err) {
    handlePgError(res, err)
  }
})

/**
 * GET /api/connections/:id/advisor
 * Real PostgreSQL diagnostics: missing PKs, unused indexes, bloat, seq scans, cache ratio.
 */
databaseRouter.get("/advisor", async (req, res) => {
  const connectionId = getConnId(req)
  try {
    const report = await withPgClient(
      connectionId,
      { enforceReadOnlyTx: true },
      async (client) => {
        const [noPkRes, unusedIdxRes, bloatRes, seqScanRes, cacheRes, longTxRes] =
          await Promise.all([
            client.query<{ schema: string; name: string }>(`
              SELECT n.nspname AS schema, c.relname AS name
              FROM pg_class c
              JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE c.relkind = 'r'
                AND n.nspname NOT IN ('pg_catalog', 'information_schema')
                AND n.nspname NOT LIKE 'pg_toast%'
                AND NOT EXISTS (
                  SELECT 1 FROM pg_index i WHERE i.indrelid = c.oid AND i.indisprimary
                )
              ORDER BY pg_total_relation_size(c.oid) DESC
              LIMIT 10
            `),
            client.query<{
              schema: string
              table_name: string
              index_name: string
              bytes: string
            }>(`
              SELECT
                s.schemaname AS schema,
                s.relname AS table_name,
                s.indexrelname AS index_name,
                pg_relation_size(s.indexrelid)::bigint AS bytes
              FROM pg_stat_user_indexes s
              JOIN pg_index i ON i.indexrelid = s.indexrelid
              WHERE s.idx_scan = 0
                AND NOT i.indisunique
                AND NOT i.indisprimary
                AND pg_relation_size(s.indexrelid) > 16384
              ORDER BY pg_relation_size(s.indexrelid) DESC
              LIMIT 10
            `),
            client.query<{
              schema: string
              name: string
              dead_tup: string
              live_tup: string
            }>(`
              SELECT
                schemaname AS schema,
                relname AS name,
                n_dead_tup::bigint AS dead_tup,
                n_live_tup::bigint AS live_tup
              FROM pg_stat_user_tables
              WHERE n_dead_tup > 500
                AND n_live_tup > 0
                AND (n_dead_tup::numeric / GREATEST(n_live_tup + n_dead_tup, 1)) > 0.15
              ORDER BY n_dead_tup DESC
              LIMIT 10
            `),
            client.query<{
              schema: string
              name: string
              seq_scan: string
              idx_scan: string
              live_tup: string
            }>(`
              SELECT
                schemaname AS schema,
                relname AS name,
                COALESCE(seq_scan, 0)::bigint AS seq_scan,
                COALESCE(idx_scan, 0)::bigint AS idx_scan,
                COALESCE(n_live_tup, 0)::bigint AS live_tup
              FROM pg_stat_user_tables
              WHERE COALESCE(n_live_tup, 0) > 1000
                AND COALESCE(seq_scan, 0) > 50
                AND COALESCE(seq_scan, 0) > COALESCE(idx_scan, 0) * 3
              ORDER BY seq_scan DESC
              LIMIT 8
            `),
            client.query<{ hit_ratio: string | null }>(`
              SELECT
                CASE
                  WHEN (blks_hit + blks_read) = 0 THEN 100
                  ELSE ROUND((blks_hit::numeric / (blks_hit + blks_read)) * 100, 2)
                END AS hit_ratio
              FROM pg_stat_database
              WHERE datname = current_database()
            `),
            client.query<{ count: string }>(`
              SELECT COUNT(*)::bigint AS count
              FROM pg_stat_activity
              WHERE datname = current_database()
                AND state = 'idle in transaction'
                AND now() - state_change > interval '30 seconds'
            `),
          ])

        const checks: Array<{
          id: string
          severity: "ok" | "warn" | "critical"
          category: "schema" | "indexes" | "vacuum" | "performance" | "connections"
          title: string
          detail: string
          target?: string
          sql?: string
        }> = []

        let score = 100

        const cacheHit = Number(cacheRes.rows[0]?.hit_ratio ?? 100)
        if (cacheHit < 90) {
          score -= 18
          checks.push({
            id: "cache-hit-low",
            severity: "critical",
            category: "performance",
            title: `Low buffer cache hit ratio (${cacheHit}%)`,
            detail:
              "Frequent disk reads detected. Consider increasing shared_buffers or adding indexes to hot tables.",
            sql: "SELECT datname, blks_hit, blks_read, round(blks_hit::numeric / NULLIF(blks_hit + blks_read, 0) * 100, 2) AS hit_pct FROM pg_stat_database WHERE datname = current_database();",
          })
        } else if (cacheHit < 95) {
          score -= 8
          checks.push({
            id: "cache-hit-warn",
            severity: "warn",
            category: "performance",
            title: `Buffer cache hit ratio at ${cacheHit}%`,
            detail: "Healthy OLTP workloads typically stay above 95%.",
          })
        } else {
          checks.push({
            id: "cache-hit-ok",
            severity: "ok",
            category: "performance",
            title: `Shared buffer cache healthy (${cacheHit}%)`,
            detail: "Most block reads are served directly from PostgreSQL memory.",
          })
        }

        const stuckTx = Number(longTxRes.rows[0]?.count ?? 0)
        if (stuckTx > 0) {
          score -= 15
          checks.push({
            id: "stuck-idle-tx",
            severity: "critical",
            category: "connections",
            title: `${stuckTx} session(s) idle in transaction > 30s`,
            detail:
              "Open idle transactions hold row locks and block autovacuum from cleaning dead tuples.",
            sql: "SELECT pid, usename, state, now() - state_change AS age, query FROM pg_stat_activity WHERE datname = current_database() AND state = 'idle in transaction' ORDER BY age DESC;",
          })
        }

        for (const t of noPkRes.rows) {
          score -= 6
          checks.push({
            id: `no-pk-${t.schema}.${t.name}`,
            severity: "warn",
            category: "schema",
            title: `Table ${t.schema}.${t.name} has no primary key`,
            detail:
              "Tables without primary keys prevent safe single-row updates, logical replication, and deterministic pagination.",
            target: `${t.schema}.${t.name}`,
            sql: `ALTER TABLE "${t.schema}"."${t.name}" ADD COLUMN id bigserial PRIMARY KEY;`,
          })
        }

        for (const idx of unusedIdxRes.rows) {
          score -= 4
          const kb = Math.round(Number(idx.bytes) / 1024)
          checks.push({
            id: `unused-idx-${idx.schema}.${idx.index_name}`,
            severity: "warn",
            category: "indexes",
            title: `Unused index ${idx.index_name} (${kb} KB)`,
            detail: `0 index scans recorded on ${idx.schema}.${idx.table_name}. Unused indexes slow down writes while occupying disk.`,
            target: `${idx.schema}.${idx.table_name}`,
            sql: `DROP INDEX CONCURRENTLY IF EXISTS "${idx.schema}"."${idx.index_name}";`,
          })
        }

        for (const b of bloatRes.rows) {
          score -= 6
          const dead = Number(b.dead_tup)
          const live = Number(b.live_tup)
          const pct = Math.round((dead / Math.max(1, dead + live)) * 100)
          checks.push({
            id: `bloat-${b.schema}.${b.name}`,
            severity: "warn",
            category: "vacuum",
            title: `Dead tuple bloat on ${b.schema}.${b.name} (${pct}%)`,
            detail: `${dead.toLocaleString()} dead tuples vs ${live.toLocaleString()} live tuples. Running VACUUM ANALYZE reclaims space and refreshes planner stats.`,
            target: `${b.schema}.${b.name}`,
            sql: `VACUUM (VERBOSE, ANALYZE) "${b.schema}"."${b.name}";`,
          })
        }

        for (const s of seqScanRes.rows) {
          score -= 5
          checks.push({
            id: `seq-scan-${s.schema}.${s.name}`,
            severity: "warn",
            category: "indexes",
            title: `High sequential scans on ${s.schema}.${s.name}`,
            detail: `${Number(s.seq_scan).toLocaleString()} sequential scans vs ${Number(s.idx_scan).toLocaleString()} index scans across ~${Number(s.live_tup).toLocaleString()} rows.`,
            target: `${s.schema}.${s.name}`,
            sql: `SELECT * FROM pg_stat_user_tables WHERE schemaname = '${s.schema}' AND relname = '${s.name}';`,
          })
        }

        if (noPkRes.rows.length === 0) {
          checks.push({
            id: "all-pk-ok",
            severity: "ok",
            category: "schema",
            title: "All user tables define a primary key",
            detail: "Every user relation supports deterministic indexing and safe row edits.",
          })
        }

        if (unusedIdxRes.rows.length === 0) {
          checks.push({
            id: "indexes-ok",
            severity: "ok",
            category: "indexes",
            title: "No bloated unused indexes detected",
            detail: "Non-unique indexes are being exercised or below the 16 KB threshold.",
          })
        }

        return {
          score: Math.max(10, Math.min(100, score)),
          checkedAt: new Date().toISOString(),
          checks,
        }
      },
    )

    res.json(report)
  } catch (err) {
    handlePgError(res, err)
  }
})

/**
 * GET /api/connections/:id/history
 */
databaseRouter.get("/history", (req, res) => {
  const connectionId = getConnId(req)
  res.json({ history: listQueryHistory(connectionId, 30) })
})

/**
 * Saved SQL Snippets
 */
databaseRouter.get("/snippets", (req, res) => {
  const connectionId = getConnId(req)
  res.json({ snippets: listSavedSnippets(connectionId) })
})

databaseRouter.post("/snippets", (req, res) => {
  const connectionId = getConnId(req)
  const parsed = z
    .object({
      title: z.string().trim().min(1, "Snippet title is required").max(80),
      sql: z.string().trim().min(1, "SQL text is required").max(100_000),
    })
    .safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid snippet." })
    return
  }
  const snippet = createSavedSnippet({
    connectionId,
    title: parsed.data.title,
    sql: parsed.data.sql,
  })
  res.status(201).json({ snippet })
})

databaseRouter.delete("/snippets/:snippetId", (req, res) => {
  const connectionId = getConnId(req)
  const snippetId = String(req.params.snippetId)
  const ok = deleteSavedSnippet(connectionId, snippetId)
  if (!ok) {
    res.status(404).json({ error: "Snippet not found." })
    return
  }
  res.json({ ok: true })
})

/**
 * GET /api/connections/:id/activity
 */
databaseRouter.get("/activity", async (req, res) => {
  const connectionId = getConnId(req)
  try {
    const sessions = await withPgClient(
      connectionId,
      { enforceReadOnlyTx: true },
      async (client) => {
        const result = await client.query<{
          pid: number
          username: string | null
          application_name: string | null
          state: string | null
          wait_event: string | null
          query: string | null
          duration_ms: string | null
          started_at: string | null
        }>(`
          SELECT
            pid,
            usename AS username,
            application_name,
            COALESCE(state, 'idle') AS state,
            wait_event,
            query,
            GREATEST(0, EXTRACT(EPOCH FROM (now() - COALESCE(query_start, state_change, backend_start))) * 1000)::bigint AS duration_ms,
            COALESCE(query_start, state_change, backend_start)::text AS started_at
          FROM pg_stat_activity
          WHERE datname = current_database()
            AND pid <> pg_backend_pid()
          ORDER BY
            CASE state WHEN 'active' THEN 0 WHEN 'idle in transaction' THEN 1 ELSE 2 END,
            duration_ms DESC
          LIMIT 100
        `)

        return result.rows.map((r) => ({
          pid: r.pid,
          username: r.username ?? "unknown",
          applicationName: r.application_name ?? "",
          state: r.state ?? "idle",
          waitEvent: r.wait_event,
          query: r.query ?? "",
          durationMs: Number(r.duration_ms ?? 0),
          startedAt: r.started_at,
        }))
      },
    )

    res.json({ sessions })
  } catch (err) {
    handlePgError(res, err)
  }
})

/**
 * POST /api/connections/:id/activity/:pid/cancel
 */
databaseRouter.post("/activity/:pid/cancel", async (req, res) => {
  const connectionId = getConnId(req)
  const pid = Number(req.params.pid)
  if (!Number.isInteger(pid) || pid <= 0) {
    res.status(400).json({ error: "Invalid process ID." })
    return
  }

  try {
    const cancelled = await withPgClient(connectionId, {}, async (client, record) => {
      if (record.read_only === 1) {
        const err = new Error("Connection is in read-only mode.") as Error & { status?: number }
        err.status = 403
        throw err
      }
      const r = await client.query<{ cancelled: boolean }>(
        "SELECT pg_cancel_backend($1) AS cancelled",
        [pid],
      )
      return r.rows[0]?.cancelled ?? false
    })
    res.json({ cancelled })
  } catch (err) {
    handlePgError(res, err)
  }
})
