import type {
  ActivitySession,
  AdvisorResponse,
  AppSettings,
  AuthStatus,
  Connection,
  CreateTableColumnInput,
  DomainVerifyResponse,
  OverviewResponse,
  QueryHistoryEntry,
  QueryResultResponse,
  SavedSnippet,
  SchemaGraphResponse,
  SettingsResponse,
  SslMode,
  TableRowsResponse,
  TableStructureResponse,
  TableSummary,
  User,
} from "@/types"

export class ApiError extends Error {
  status: number
  code: string | null

  constructor(message: string, status: number, code: string | null = null) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    ...init,
  })

  let data: unknown = null
  const text = await res.text()
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = { error: text }
    }
  }

  if (!res.ok) {
    const errObj = (data ?? {}) as { error?: string; code?: string | null }
    throw new ApiError(
      errObj.error || `Request failed with status ${res.status}`,
      res.status,
      errObj.code ?? null,
    )
  }

  return data as T
}

export const api = {
  auth: {
    status: () => request<AuthStatus>("/api/auth/status"),
    setup: (body: { name: string; email: string; password: string }) =>
      request<{ user: User }>("/api/auth/setup", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    login: (body: { email: string; password: string }) =>
      request<{ user: User }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    logout: () => request<{ ok: boolean }>("/api/auth/logout", { method: "POST" }),
  },

  connections: {
    list: () => request<{ connections: Connection[] }>("/api/connections"),
    test: (body: { url: string; sslMode?: SslMode }) =>
      request<{ ok: true; version: string; database: string; latencyMs: number; sslMode: SslMode }>(
        "/api/connections/test",
        { method: "POST", body: JSON.stringify(body) },
      ),
    testSaved: (id: string) =>
      request<{ ok: true; version: string; database: string; latencyMs: number }>(
        `/api/connections/${encodeURIComponent(id)}/test`,
        { method: "POST" },
      ),
    create: (body: { name: string; url: string; sslMode?: SslMode; readOnly: boolean }) =>
      request<{ connection: Connection }>("/api/connections", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    update: (
      id: string,
      body: { name?: string; url?: string; sslMode?: SslMode; readOnly?: boolean },
    ) =>
      request<{ connection: Connection }>(`/api/connections/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
    remove: (id: string) =>
      request<{ ok: boolean }>(`/api/connections/${encodeURIComponent(id)}`, {
        method: "DELETE",
      }),
  },

  db: {
    overview: (connId: string) =>
      request<OverviewResponse>(`/api/connections/${encodeURIComponent(connId)}/overview`),

    tables: (connId: string) =>
      request<{ tables: TableSummary[] }>(`/api/connections/${encodeURIComponent(connId)}/tables`),

    createTable: (
      connId: string,
      body: { schema: string; name: string; columns: CreateTableColumnInput[] },
    ) =>
      request<{ ok: boolean; schema: string; table: string }>(
        `/api/connections/${encodeURIComponent(connId)}/tables`,
        { method: "POST", body: JSON.stringify(body) },
      ),

    structure: (connId: string, schema: string, table: string) =>
      request<TableStructureResponse>(
        `/api/connections/${encodeURIComponent(connId)}/tables/${encodeURIComponent(schema)}/${encodeURIComponent(table)}/structure`,
      ),

    schemaGraph: (connId: string) =>
      request<SchemaGraphResponse>(
        `/api/connections/${encodeURIComponent(connId)}/schema-graph`,
      ),

    advisor: (connId: string) =>
      request<AdvisorResponse>(
        `/api/connections/${encodeURIComponent(connId)}/advisor`,
      ),

    rows: (
      connId: string,
      schema: string,
      table: string,
      params: { limit?: number; offset?: number; search?: string; sortBy?: string; sortDir?: "asc" | "desc" },
    ) => {
      const qs = new URLSearchParams()
      if (params.limit) qs.set("limit", String(params.limit))
      if (params.offset) qs.set("offset", String(params.offset))
      if (params.search) qs.set("search", params.search)
      if (params.sortBy) qs.set("sortBy", params.sortBy)
      if (params.sortDir) qs.set("sortDir", params.sortDir)
      return request<TableRowsResponse>(
        `/api/connections/${encodeURIComponent(connId)}/tables/${encodeURIComponent(schema)}/${encodeURIComponent(table)}/rows?${qs.toString()}`,
      )
    },

    insertRow: (connId: string, schema: string, table: string, values: Record<string, unknown>) =>
      request<{ row: Record<string, unknown> }>(
        `/api/connections/${encodeURIComponent(connId)}/tables/${encodeURIComponent(schema)}/${encodeURIComponent(table)}/rows`,
        { method: "POST", body: JSON.stringify({ values }) },
      ),

    updateRow: (
      connId: string,
      schema: string,
      table: string,
      primaryKey: Record<string, unknown>,
      values: Record<string, unknown>,
    ) =>
      request<{ row: Record<string, unknown> }>(
        `/api/connections/${encodeURIComponent(connId)}/tables/${encodeURIComponent(schema)}/${encodeURIComponent(table)}/rows`,
        { method: "PATCH", body: JSON.stringify({ primaryKey, values }) },
      ),

    deleteRow: (
      connId: string,
      schema: string,
      table: string,
      primaryKey: Record<string, unknown>,
      confirmTable: string,
    ) =>
      request<{ deletedCount: number }>(
        `/api/connections/${encodeURIComponent(connId)}/tables/${encodeURIComponent(schema)}/${encodeURIComponent(table)}/rows`,
        { method: "DELETE", body: JSON.stringify({ primaryKey, confirmTable }) },
      ),

    truncateTable: (connId: string, schema: string, table: string, confirmName: string) =>
      request<{ ok: boolean }>(
        `/api/connections/${encodeURIComponent(connId)}/tables/${encodeURIComponent(schema)}/${encodeURIComponent(table)}/truncate`,
        { method: "POST", body: JSON.stringify({ confirmName }) },
      ),

    dropTable: (connId: string, schema: string, table: string, confirmName: string) =>
      request<{ ok: boolean }>(
        `/api/connections/${encodeURIComponent(connId)}/tables/${encodeURIComponent(schema)}/${encodeURIComponent(table)}`,
        { method: "DELETE", body: JSON.stringify({ confirmName }) },
      ),

    query: (connId: string, sql: string, confirmDestructive = false) =>
      request<QueryResultResponse>(`/api/connections/${encodeURIComponent(connId)}/query`, {
        method: "POST",
        body: JSON.stringify({ sql, confirmDestructive }),
      }),

    history: (connId: string) =>
      request<{ history: QueryHistoryEntry[] }>(
        `/api/connections/${encodeURIComponent(connId)}/history`,
      ),

    snippets: (connId: string) =>
      request<{ snippets: SavedSnippet[] }>(
        `/api/connections/${encodeURIComponent(connId)}/snippets`,
      ),

    saveSnippet: (connId: string, body: { title: string; sql: string }) =>
      request<{ snippet: SavedSnippet }>(
        `/api/connections/${encodeURIComponent(connId)}/snippets`,
        { method: "POST", body: JSON.stringify(body) },
      ),

    deleteSnippet: (connId: string, snippetId: string) =>
      request<{ ok: boolean }>(
        `/api/connections/${encodeURIComponent(connId)}/snippets/${encodeURIComponent(snippetId)}`,
        { method: "DELETE" },
      ),

    activity: (connId: string) =>
      request<{ sessions: ActivitySession[] }>(
        `/api/connections/${encodeURIComponent(connId)}/activity`,
      ),

    cancelPid: (connId: string, pid: number) =>
      request<{ cancelled: boolean }>(
        `/api/connections/${encodeURIComponent(connId)}/activity/${pid}/cancel`,
        { method: "POST" },
      ),
  },

  settings: {
    get: () => request<SettingsResponse>("/api/settings"),
    updateProfile: (body: { name: string; email: string }) =>
      request<{ user: User }>("/api/settings/profile", {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
    changePassword: (body: {
      currentPassword: string
      newPassword: string
      revokeOtherSessions?: boolean
    }) =>
      request<{ ok: boolean; revokedCount: number }>("/api/settings/password", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    revokeOtherSessions: () =>
      request<{ ok: boolean; revokedCount: number; activeSessions: number }>(
        "/api/settings/sessions/others",
        { method: "DELETE" },
      ),
    updateDomain: (body: {
      customDomain: string
      protocol: "https" | "http"
      secureCookies: boolean
      trustProxy: boolean
    }) =>
      request<{ settings: AppSettings }>("/api/settings/domain", {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
    verifyDomain: (domain: string) =>
      request<DomainVerifyResponse>("/api/settings/domain/verify", {
        method: "POST",
        body: JSON.stringify({ domain }),
      }),
    updatePreferences: (body: { statementTimeoutMs: number; defaultReadOnly: boolean }) =>
      request<{ settings: AppSettings }>("/api/settings/preferences", {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
  },
}
