import path from "node:path"
import crypto from "node:crypto"
import { DatabaseSync } from "node:sqlite"
import { getDataDir } from "./crypto.js"

export type SslMode = "disable" | "require" | "verify-full"

export interface AdminUserRecord {
  id: string
  name: string
  email: string
  password_hash: string
  created_at: string
}

export interface SafeUser {
  id: string
  name: string
  email: string
  createdAt: string
}

export interface ConnectionRecord {
  id: string
  name: string
  encrypted_url: string
  host: string
  port: number
  database_name: string
  username: string
  ssl_mode: SslMode
  read_only: number
  created_at: string
  updated_at: string
}

export interface SafeConnection {
  id: string
  name: string
  host: string
  port: number
  database: string
  username: string
  sslMode: SslMode
  readOnly: boolean
  createdAt: string
  updatedAt: string
}

export interface StorageSnapshot {
  id: number
  connectionId: string
  bytes: number
  sampledAt: string
}

export interface QueryHistoryEntry {
  id: number
  connectionId: string
  sql: string
  durationMs: number
  rowCount: number
  status: "ok" | "error"
  errorMessage: string | null
  executedAt: string
}

const dbPath = path.join(getDataDir(), "opentrove.db")
export const sqlite = new DatabaseSync(dbPath)

sqlite.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS admin_users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES admin_users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS connections (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    encrypted_url TEXT NOT NULL,
    host TEXT NOT NULL,
    port INTEGER NOT NULL,
    database_name TEXT NOT NULL,
    username TEXT NOT NULL,
    ssl_mode TEXT NOT NULL DEFAULT 'disable',
    read_only INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS storage_snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    connection_id TEXT NOT NULL,
    bytes INTEGER NOT NULL,
    sampled_at TEXT NOT NULL,
    FOREIGN KEY (connection_id) REFERENCES connections(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_snapshots_conn_time
    ON storage_snapshots (connection_id, sampled_at);

  CREATE TABLE IF NOT EXISTS query_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    connection_id TEXT NOT NULL,
    sql_text TEXT NOT NULL,
    duration_ms INTEGER NOT NULL,
    row_count INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL,
    error_message TEXT,
    executed_at TEXT NOT NULL,
    FOREIGN KEY (connection_id) REFERENCES connections(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_history_conn_time
    ON query_history (connection_id, executed_at DESC);

  CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS saved_snippets (
    id TEXT PRIMARY KEY,
    connection_id TEXT NOT NULL,
    title TEXT NOT NULL,
    sql_text TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (connection_id) REFERENCES connections(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_snippets_conn
    ON saved_snippets (connection_id, created_at DESC);
`)

export function toSafeUser(row: AdminUserRecord): SafeUser {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    createdAt: row.created_at,
  }
}

export function toSafeConnection(row: ConnectionRecord): SafeConnection {
  return {
    id: row.id,
    name: row.name,
    host: row.host,
    port: row.port,
    database: row.database_name,
    username: row.username,
    sslMode: row.ssl_mode,
    readOnly: row.read_only === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function countAdminUsers(): number {
  const row = sqlite
    .prepare("SELECT COUNT(*) as count FROM admin_users")
    .get() as { count: number }
  return row.count
}

export function createAdminUser(input: {
  name: string
  email: string
  passwordHash: string
}): SafeUser {
  const id = `usr_${crypto.randomBytes(8).toString("hex")}`
  const now = new Date().toISOString()
  sqlite
    .prepare(
      "INSERT INTO admin_users (id, name, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?)",
    )
    .run(id, input.name, input.email.toLowerCase(), input.passwordHash, now)
  return { id, name: input.name, email: input.email.toLowerCase(), createdAt: now }
}

export function findAdminByEmail(email: string): AdminUserRecord | undefined {
  return sqlite
    .prepare("SELECT * FROM admin_users WHERE email = ?")
    .get(email.toLowerCase()) as AdminUserRecord | undefined
}

export function findAdminById(id: string): AdminUserRecord | undefined {
  return sqlite
    .prepare("SELECT * FROM admin_users WHERE id = ?")
    .get(id) as AdminUserRecord | undefined
}

export function updateAdminProfile(
  id: string,
  patch: { name: string; email: string },
): SafeUser {
  sqlite
    .prepare("UPDATE admin_users SET name = ?, email = ? WHERE id = ?")
    .run(patch.name, patch.email.toLowerCase(), id)
  const updated = findAdminById(id)!
  return toSafeUser(updated)
}

export function updateAdminPassword(id: string, passwordHash: string) {
  sqlite
    .prepare("UPDATE admin_users SET password_hash = ? WHERE id = ?")
    .run(passwordHash, id)
}

export function countUserSessions(userId: string): number {
  const row = sqlite
    .prepare(
      "SELECT COUNT(*) as count FROM sessions WHERE user_id = ? AND expires_at > ?",
    )
    .get(userId, new Date().toISOString()) as { count: number }
  return row.count
}

export function deleteOtherSessions(userId: string, keepTokenHash: string): number {
  const res = sqlite
    .prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?")
    .run(userId, keepTokenHash)
  return Number(res.changes)
}

export interface AppSettings {
  customDomain: string
  protocol: "https" | "http"
  secureCookies: boolean
  trustProxy: boolean
  statementTimeoutMs: number
  defaultReadOnly: boolean
}

const DEFAULT_SETTINGS: AppSettings = {
  customDomain: "",
  protocol: "https",
  secureCookies: process.env.OPENTROVE_SECURE_COOKIES === "true",
  trustProxy: true,
  statementTimeoutMs: 15_000,
  defaultReadOnly: true,
}

export function getAppSettings(): AppSettings {
  const rows = sqlite
    .prepare("SELECT key, value FROM app_settings")
    .all() as Array<{ key: string; value: string }>

  const map = new Map(rows.map((r) => [r.key, r.value]))
  const timeoutRaw = Number(map.get("statementTimeoutMs"))
  const protocolRaw = map.get("protocol")

  return {
    customDomain: map.get("customDomain") ?? DEFAULT_SETTINGS.customDomain,
    protocol: protocolRaw === "http" ? "http" : "https",
    secureCookies: map.has("secureCookies")
      ? map.get("secureCookies") === "true"
      : DEFAULT_SETTINGS.secureCookies,
    trustProxy: map.has("trustProxy")
      ? map.get("trustProxy") === "true"
      : DEFAULT_SETTINGS.trustProxy,
    statementTimeoutMs:
      Number.isFinite(timeoutRaw) && timeoutRaw >= 1000 && timeoutRaw <= 60_000
        ? timeoutRaw
        : DEFAULT_SETTINGS.statementTimeoutMs,
    defaultReadOnly: map.has("defaultReadOnly")
      ? map.get("defaultReadOnly") === "true"
      : DEFAULT_SETTINGS.defaultReadOnly,
  }
}

export function saveAppSettings(patch: Partial<AppSettings>): AppSettings {
  const now = new Date().toISOString()
  const stmt = sqlite.prepare(
    `INSERT INTO app_settings (key, value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  )

  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue
    stmt.run(k, String(v), now)
  }

  return getAppSettings()
}

export function createSession(tokenHash: string, userId: string, ttlDays = 14) {
  const now = new Date()
  const expires = new Date(now.getTime() + ttlDays * 24 * 60 * 60 * 1000)
  sqlite
    .prepare(
      "INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
    )
    .run(tokenHash, userId, expires.toISOString(), now.toISOString())
}

export function getUserBySessionHash(tokenHash: string): SafeUser | null {
  const row = sqlite
    .prepare(
      `SELECT u.id, u.name, u.email, u.password_hash, u.created_at, s.expires_at
       FROM sessions s
       JOIN admin_users u ON u.id = s.user_id
       WHERE s.token_hash = ?`,
    )
    .get(tokenHash) as (AdminUserRecord & { expires_at: string }) | undefined

  if (!row) return null
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    deleteSession(tokenHash)
    return null
  }
  return toSafeUser(row)
}

export function deleteSession(tokenHash: string) {
  sqlite.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash)
}

export function listConnections(): SafeConnection[] {
  const rows = sqlite
    .prepare("SELECT * FROM connections ORDER BY created_at ASC")
    .all() as unknown as ConnectionRecord[]
  return rows.map(toSafeConnection)
}

export function getConnectionRecord(id: string): ConnectionRecord | undefined {
  return sqlite
    .prepare("SELECT * FROM connections WHERE id = ?")
    .get(id) as ConnectionRecord | undefined
}

export function insertConnection(input: {
  name: string
  encryptedUrl: string
  host: string
  port: number
  database: string
  username: string
  sslMode: SslMode
  readOnly: boolean
}): SafeConnection {
  const id = `conn_${crypto.randomBytes(8).toString("hex")}`
  const now = new Date().toISOString()
  sqlite
    .prepare(
      `INSERT INTO connections
        (id, name, encrypted_url, host, port, database_name, username, ssl_mode, read_only, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      input.name,
      input.encryptedUrl,
      input.host,
      input.port,
      input.database,
      input.username,
      input.sslMode,
      input.readOnly ? 1 : 0,
      now,
      now,
    )
  const created = getConnectionRecord(id)!
  return toSafeConnection(created)
}

export function updateConnection(
  id: string,
  patch: {
    name?: string
    encryptedUrl?: string
    host?: string
    port?: number
    database?: string
    username?: string
    sslMode?: SslMode
    readOnly?: boolean
  },
): SafeConnection | null {
  const existing = getConnectionRecord(id)
  if (!existing) return null
  const now = new Date().toISOString()
  sqlite
    .prepare(
      `UPDATE connections
       SET name = ?, encrypted_url = ?, host = ?, port = ?, database_name = ?, username = ?, ssl_mode = ?, read_only = ?, updated_at = ?
       WHERE id = ?`,
    )
    .run(
      patch.name ?? existing.name,
      patch.encryptedUrl ?? existing.encrypted_url,
      patch.host ?? existing.host,
      patch.port ?? existing.port,
      patch.database ?? existing.database_name,
      patch.username ?? existing.username,
      patch.sslMode ?? existing.ssl_mode,
      patch.readOnly === undefined ? existing.read_only : patch.readOnly ? 1 : 0,
      now,
      id,
    )
  return toSafeConnection(getConnectionRecord(id)!)
}

export function deleteConnectionRecord(id: string): boolean {
  const res = sqlite.prepare("DELETE FROM connections WHERE id = ?").run(id)
  return res.changes > 0
}

export function recordStorageSnapshot(
  connectionId: string,
  bytes: number,
  minIntervalMs = 15 * 60 * 1000,
) {
  const latest = sqlite
    .prepare(
      "SELECT sampled_at FROM storage_snapshots WHERE connection_id = ? ORDER BY sampled_at DESC LIMIT 1",
    )
    .get(connectionId) as { sampled_at: string } | undefined

  if (latest) {
    const elapsed = Date.now() - new Date(latest.sampled_at).getTime()
    if (elapsed < minIntervalMs) return
  }

  sqlite
    .prepare(
      "INSERT INTO storage_snapshots (connection_id, bytes, sampled_at) VALUES (?, ?, ?)",
    )
    .run(connectionId, bytes, new Date().toISOString())
}

export function listStorageSnapshots(
  connectionId: string,
  limit = 48,
): StorageSnapshot[] {
  const rows = sqlite
    .prepare(
      `SELECT id, connection_id, bytes, sampled_at
       FROM storage_snapshots
       WHERE connection_id = ?
       ORDER BY sampled_at DESC
       LIMIT ?`,
    )
    .all(connectionId, limit) as Array<{
    id: number
    connection_id: string
    bytes: number
    sampled_at: string
  }>

  return rows.reverse().map((r) => ({
    id: r.id,
    connectionId: r.connection_id,
    bytes: r.bytes,
    sampledAt: r.sampled_at,
  }))
}

export function appendQueryHistory(entry: {
  connectionId: string
  sql: string
  durationMs: number
  rowCount: number
  status: "ok" | "error"
  errorMessage?: string | null
}) {
  sqlite
    .prepare(
      `INSERT INTO query_history
        (connection_id, sql_text, duration_ms, row_count, status, error_message, executed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      entry.connectionId,
      entry.sql,
      entry.durationMs,
      entry.rowCount,
      entry.status,
      entry.errorMessage ?? null,
      new Date().toISOString(),
    )
}

export function listQueryHistory(
  connectionId: string,
  limit = 30,
): QueryHistoryEntry[] {
  const rows = sqlite
    .prepare(
      `SELECT id, connection_id, sql_text, duration_ms, row_count, status, error_message, executed_at
       FROM query_history
       WHERE connection_id = ?
       ORDER BY id DESC
       LIMIT ?`,
    )
    .all(connectionId, limit) as Array<{
    id: number
    connection_id: string
    sql_text: string
    duration_ms: number
    row_count: number
    status: "ok" | "error"
    error_message: string | null
    executed_at: string
  }>

  return rows.map((r) => ({
    id: r.id,
    connectionId: r.connection_id,
    sql: r.sql_text,
    durationMs: r.duration_ms,
    rowCount: r.row_count,
    status: r.status,
    errorMessage: r.error_message,
    executedAt: r.executed_at,
  }))
}

export interface SavedSnippet {
  id: string
  connectionId: string
  title: string
  sql: string
  createdAt: string
}

export function listSavedSnippets(connectionId: string): SavedSnippet[] {
  const rows = sqlite
    .prepare(
      `SELECT id, connection_id, title, sql_text, created_at
       FROM saved_snippets
       WHERE connection_id = ?
       ORDER BY created_at DESC`,
    )
    .all(connectionId) as Array<{
    id: string
    connection_id: string
    title: string
    sql_text: string
    created_at: string
  }>
  return rows.map((r) => ({
    id: r.id,
    connectionId: r.connection_id,
    title: r.title,
    sql: r.sql_text,
    createdAt: r.created_at,
  }))
}

export function createSavedSnippet(input: {
  connectionId: string
  title: string
  sql: string
}): SavedSnippet {
  const id = `snp_${crypto.randomBytes(6).toString("hex")}`
  const createdAt = new Date().toISOString()
  sqlite
    .prepare(
      "INSERT INTO saved_snippets (id, connection_id, title, sql_text, created_at) VALUES (?, ?, ?, ?, ?)",
    )
    .run(id, input.connectionId, input.title, input.sql, createdAt)
  return { id, connectionId: input.connectionId, title: input.title, sql: input.sql, createdAt }
}

export function deleteSavedSnippet(connectionId: string, snippetId: string): boolean {
  const res = sqlite
    .prepare("DELETE FROM saved_snippets WHERE id = ? AND connection_id = ?")
    .run(snippetId, connectionId)
  return Number(res.changes) > 0
}
