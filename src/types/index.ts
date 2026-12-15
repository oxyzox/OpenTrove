export type SslMode = "disable" | "require" | "verify-full"

export interface User {
  id: string
  name: string
  email: string
  createdAt: string
}

export interface AuthStatus {
  needsSetup: boolean
  user: User | null
}

export interface Connection {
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

export interface LargestTable {
  schema: string
  name: string
  rowEstimate: number
  totalBytes: number
  indexBytes: number
}

export interface OverviewResponse {
  server: {
    id: string
    name: string
    host: string
    port: number
    database: string
    username: string
    sslMode: SslMode
    readOnly: boolean
    version: string
    fullVersion?: string
  }
  stats: {
    databaseSizeBytes: number
    tableCount: number
    activeConnections: number
    totalConnections: number
    maxConnections: number
    cacheHitRatio: number
    uptimeSeconds: number
  }
  transactions: {
    commits: number
    rollbacks: number
    deadlocks: number
    rowsInserted: number
    rowsUpdated: number
    rowsDeleted: number
  }
  extensions: Array<{ name: string; version: string }>
  schemas: Array<{ name: string; tableCount: number; totalBytes: number }>
  largestTables: LargestTable[]
  storageHistory: StorageSnapshot[]
}

export interface TableStructureResponse {
  schema: string
  table: string
  columns: ColumnMeta[]
  indexes: Array<{ name: string; definition: string }>
  foreignKeys: Array<{ name: string; column: string; references: string }>
}

export interface SavedSnippet {
  id: string
  connectionId: string
  title: string
  sql: string
  createdAt: string
}

export interface SchemaGraphColumn {
  name: string
  type: string
  nullable: boolean
  defaultValue: string | null
  isPrimaryKey: boolean
  isForeignKey: boolean
}

export interface SchemaGraphNode {
  id: string
  schema: string
  name: string
  rowEstimate: number
  totalBytes: number
  columns: SchemaGraphColumn[]
}

export interface SchemaGraphEdge {
  id: string
  constraintName: string
  from: string
  fromColumn: string
  to: string
  toColumn: string
}

export interface SchemaGraphResponse {
  nodes: SchemaGraphNode[]
  edges: SchemaGraphEdge[]
}

export interface AdvisorCheck {
  id: string
  severity: "ok" | "warn" | "critical"
  category: "schema" | "indexes" | "vacuum" | "performance" | "connections"
  title: string
  detail: string
  target?: string
  sql?: string
}

export interface AdvisorResponse {
  score: number
  checkedAt: string
  checks: AdvisorCheck[]
}

export interface TableSummary {
  schema: string
  name: string
  rowEstimate: number
  totalBytes: number
  tableBytes: number
  indexBytes: number
  lastAnalyzedAt: string | null
  primaryKeys: string[]
}

export interface ColumnMeta {
  name: string
  dataType: string
  udtName: string
  isNullable: boolean
  defaultValue: string | null
  isPrimaryKey: boolean
}

export interface TableRowsResponse {
  schema: string
  table: string
  columns: ColumnMeta[]
  primaryKeys: string[]
  rows: Array<Record<string, unknown>>
  limit: number
  offset: number
  hasMore: boolean
  durationMs: number
}

export interface QueryResultResponse {
  columns: string[]
  rows: Array<Record<string, unknown>>
  rowCount: number
  command: string
  durationMs: number
  truncated: boolean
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

export interface ActivitySession {
  pid: number
  username: string
  applicationName: string
  state: string
  waitEvent: string | null
  query: string
  durationMs: number
  startedAt: string | null
}

export interface AppSettings {
  customDomain: string
  protocol: "https" | "http"
  secureCookies: boolean
  trustProxy: boolean
  statementTimeoutMs: number
  defaultReadOnly: boolean
}

export interface SettingsResponse {
  settings: AppSettings
  runtime: {
    port: number
    dataDir: string
    masterKeySource: "environment" | "data-volume"
    nodeVersion: string
    connectionsCount: number
    activeSessions: number
  }
}

export interface DomainVerifyResponse {
  domain: string
  resolved: boolean
  records: {
    a: string[]
    aaaa: string[]
    cname: string[]
  }
  checkedAt: string
}

export interface CreateTableColumnInput {
  name: string
  type: string
  primaryKey: boolean
  nullable: boolean
  defaultExpr: "none" | "now()" | "gen_random_uuid()" | "true" | "false" | "0"
}
