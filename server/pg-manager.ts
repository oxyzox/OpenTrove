import dns from "node:dns"
import pg, { type Pool, type PoolClient } from "pg"
import { decryptSecret } from "./crypto.js"
import {
  getAppSettings,
  getConnectionRecord,
  type ConnectionRecord,
  type SslMode,
} from "./db.js"

// Prefer IPv4 DNS records globally so dual-stack cloud DBs don't fail on IPv4-only networks
dns.setDefaultResultOrder("ipv4first")

// Preserve precision & timezone fidelity by keeping large ints / dates as strings
pg.types.setTypeParser(20, (val) => val) // int8 / bigint
pg.types.setTypeParser(1700, (val) => val) // numeric
pg.types.setTypeParser(1082, (val) => val) // date
pg.types.setTypeParser(1114, (val) => val) // timestamp
pg.types.setTypeParser(1184, (val) => val) // timestamptz

const MANAGED_SSL_HOST_PATTERNS = [
  /\.supabase\.(co|com)$/i,
  /\.neon\.tech$/i,
  /\.rds\.amazonaws\.com$/i,
  /\.render\.com$/i,
  /\.railway\.app$/i,
  /\.rlwy\.net$/i,
  /\.aivencloud\.com$/i,
  /\.cockroachlabs\.cloud$/i,
  /\.database\.azure\.com$/i,
  /\.elephantsql\.com$/i,
  /\.tembo\.io$/i,
]

export function isLikelyCloudHost(host: string): boolean {
  return MANAGED_SSL_HOST_PATTERNS.some((re) => re.test(host))
}

export interface ParsedPgUrl {
  host: string
  port: number
  database: string
  username: string
  inferredSslMode: SslMode
}

export function parsePostgresUrl(rawUrl: string): ParsedPgUrl {
  let parsed: URL
  try {
    parsed = new URL(rawUrl.trim())
  } catch {
    throw new Error(
      "Invalid PostgreSQL URL format. Expected postgresql://user:pass@host:5432/dbname",
    )
  }

  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error("Connection URL must start with postgres:// or postgresql://")
  }

  const host = parsed.hostname
  if (!host) throw new Error("Connection URL is missing a host.")

  const port = parsed.port ? Number(parsed.port) : 5432
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("Connection URL has an invalid port.")
  }

  const database = decodeURIComponent(parsed.pathname.replace(/^\//, "")) || "postgres"
  const username = decodeURIComponent(parsed.username || "postgres")

  const sslParam = (parsed.searchParams.get("sslmode") || "").toLowerCase()
  let inferredSslMode: SslMode = isLikelyCloudHost(host) ? "require" : "disable"
  if (sslParam === "disable") {
    inferredSslMode = "disable"
  } else if (sslParam === "verify-full" || sslParam === "verify-ca") {
    inferredSslMode = "verify-full"
  } else if (sslParam === "require" || sslParam === "prefer") {
    inferredSslMode = "require"
  }

  return { host, port, database, username, inferredSslMode }
}

/**
 * Formats low-level Node/pg network & auth errors into actionable guidance.
 */
export function formatPgError(err: unknown, hostHint?: string): string {
  const e = err as {
    code?: string
    errno?: number
    message?: string
    address?: string
    port?: number
    detail?: string
  }
  const msg = e?.message || "PostgreSQL connection failed."
  const isIpv6Address = typeof e?.address === "string" && e.address.includes(":")

  if (e?.code === "ENETUNREACH" && isIpv6Address) {
    const isSupabase =
      hostHint?.includes("supabase.co") || msg.includes("supabase")
    return isSupabase
      ? `IPv6 network unreachable (${e.address}:${e.port ?? 5432}). Supabase direct connections are IPv6-only — switch to the Supabase Session or Transaction Pooler URL (*.pooler.supabase.com) for IPv4 support.`
      : `IPv6 network unreachable (${e.address}:${e.port ?? 5432}). This database host resolved to an IPv6 address, but this machine has no IPv6 route. Use an IPv4 hostname/pooler URL or enable IPv6 on your server.`
  }

  if (e?.code === "ENETUNREACH") {
    return `Network unreachable (${e.address ?? hostHint ?? "database host"}). Verify firewall rules, VPN, or routing from the OpenTrove server.`
  }

  if (e?.code === "ECONNREFUSED") {
    return `Connection refused at ${e.address ?? hostHint ?? "host"}:${e.port ?? 5432}. Ensure PostgreSQL is running and listening on that port.`
  }

  if (e?.code === "ENOTFOUND") {
    return `DNS lookup failed for "${hostHint ?? "host"}". Double-check the hostname in your connection URL.`
  }

  if (e?.code === "28P01") {
    return "Authentication failed: invalid PostgreSQL username or password."
  }

  if (e?.code === "3D000") {
    return `Database does not exist (${msg}). Check the database name at the end of your URL.`
  }

  if (
    msg.includes("no pg_hba.conf entry") ||
    msg.includes("SSL") ||
    msg.includes("self-signed")
  ) {
    return `${msg} — try switching the SSL mode to "require" in Connection Settings.`
  }

  return e?.detail ? `${msg} (${e.detail})` : msg
}

function buildSslConfig(sslMode: SslMode): pg.PoolConfig["ssl"] {
  if (sslMode === "disable") return false
  if (sslMode === "verify-full") return { rejectUnauthorized: true }
  return { rejectUnauthorized: false }
}

function stripSslModeParam(rawUrl: string): string {
  try {
    const u = new URL(rawUrl.trim())
    u.searchParams.delete("sslmode")
    return u.toString()
  } catch {
    return rawUrl.trim()
  }
}

/**
 * Resolves IPv4 first when connecting so dual-stack hosts don't hit IPv6 ENETUNREACH.
 * Falls back to default lookup (IPv6) if no IPv4 A record exists.
 */
async function resolveHostPreferIpv4(hostname: string): Promise<string | null> {
  if (/^\d+\.\d+\.\d+\.\d+$/.test(hostname) || hostname.includes(":")) {
    return null
  }
  try {
    const res = await dns.promises.lookup(hostname, { family: 4 })
    return res.address
  } catch {
    return null
  }
}

async function buildClientConfig(
  rawUrl: string,
  sslMode: SslMode,
  applicationName: string,
): Promise<pg.PoolConfig> {
  const cleanedUrl = stripSslModeParam(rawUrl)
  const parsed = new URL(cleanedUrl)
  const hostname = parsed.hostname
  const ipv4 = await resolveHostPreferIpv4(hostname)

  const baseSsl = buildSslConfig(sslMode)
  const ssl =
    baseSsl && typeof baseSsl === "object" && ipv4
      ? { ...baseSsl, servername: hostname }
      : baseSsl

  if (ipv4) {
    parsed.hostname = ipv4
  }

  return {
    connectionString: parsed.toString(),
    ssl,
    connectionTimeoutMillis: 10_000,
    application_name: applicationName,
  }
}

const pools = new Map<string, Pool>()

async function getOrCreatePool(record: ConnectionRecord): Promise<Pool> {
  const existing = pools.get(record.id)
  if (existing) return existing

  const rawUrl = decryptSecret(record.encrypted_url)
  const config = await buildClientConfig(rawUrl, record.ssl_mode, "opentrove")
  const pool = new pg.Pool({
    ...config,
    max: 5,
    idleTimeoutMillis: 60_000,
  })

  pool.on("error", (err) => {
    console.error(`[pg-pool:${record.id}] idle client error:`, err.message)
  })

  pools.set(record.id, pool)
  return pool
}

export async function evictPool(connectionId: string): Promise<void> {
  const pool = pools.get(connectionId)
  if (!pool) return
  pools.delete(connectionId)
  try {
    await pool.end()
  } catch {
    // Ignore close errors
  }
}

export async function closeAllPools(): Promise<void> {
  await Promise.all([...pools.keys()].map((id) => evictPool(id)))
}

export async function testPostgresConnection(
  rawUrl: string,
  sslMode: SslMode,
): Promise<{ version: string; database: string; latencyMs: number }> {
  const info = parsePostgresUrl(rawUrl)
  const start = Date.now()
  const config = await buildClientConfig(rawUrl, sslMode, "opentrove-test")
  const client = new pg.Client(config)

  try {
    await client.connect()
    const res = await client.query<{ version: string; db: string }>(
      "SELECT current_database() AS db, version() AS version",
    )
    const latencyMs = Date.now() - start
    const fullVersion = res.rows[0]?.version ?? "PostgreSQL"
    const shortVersion = fullVersion.split(",")[0]?.trim() || fullVersion
    return {
      version: shortVersion,
      database: res.rows[0]?.db ?? info.database,
      latencyMs,
    }
  } catch (err) {
    throw new Error(formatPgError(err, info.host))
  } finally {
    await client.end().catch(() => {})
  }
}

export async function testSavedConnection(
  connectionId: string,
): Promise<{ version: string; database: string; latencyMs: number }> {
  const record = getConnectionRecord(connectionId)
  if (!record) {
    const err = new Error("Connection not found.") as Error & { status?: number }
    err.status = 404
    throw err
  }
  const rawUrl = decryptSecret(record.encrypted_url)
  return testPostgresConnection(rawUrl, record.ssl_mode)
}

export async function withPgClient<T>(
  connectionId: string,
  options: { enforceReadOnlyTx?: boolean; statementTimeoutMs?: number },
  fn: (client: PoolClient, record: ConnectionRecord) => Promise<T>,
): Promise<T> {
  const record = getConnectionRecord(connectionId)
  if (!record) {
    const err = new Error("Connection not found.") as Error & { status?: number }
    err.status = 404
    throw err
  }

  let client: PoolClient
  try {
    const pool = await getOrCreatePool(record)
    client = await pool.connect()
  } catch (err) {
    const formatted = new Error(formatPgError(err, record.host)) as Error & {
      status?: number
      code?: string
    }
    formatted.status = 502
    formatted.code = (err as { code?: string })?.code
    throw formatted
  }

  const configuredTimeout = getAppSettings().statementTimeoutMs
  const timeoutMs = options.statementTimeoutMs ?? configuredTimeout
  const useReadOnlyTx = options.enforceReadOnlyTx && record.read_only === 1

  try {
    await client.query(
      `SET statement_timeout = ${Math.max(1000, Math.min(60_000, timeoutMs))}`,
    )
    if (useReadOnlyTx) {
      await client.query("BEGIN TRANSACTION READ ONLY")
    }
    const result = await fn(client, record)
    if (useReadOnlyTx) {
      await client.query("COMMIT")
    }
    return result
  } catch (err) {
    if (useReadOnlyTx) {
      await client.query("ROLLBACK").catch(() => {})
    }
    throw err
  } finally {
    client.release()
  }
}
