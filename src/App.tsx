import { useEffect, useMemo, useState } from "react"
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom"
import { Toaster } from "sonner"
import { ConnectionModal } from "@/components/connections/connection-modal"
import { AppShell } from "@/components/layout/app-shell"
import { BrandMark } from "@/components/ui/brand-mark"
import { api } from "@/lib/api"
import { ThemeProvider, useTheme } from "@/lib/theme"
import { ActivityPage } from "@/pages/activity-page"
import { AuthPage } from "@/pages/auth-page"
import { ConnectionsPage } from "@/pages/connections-page"
import { OverviewPage } from "@/pages/overview-page"
import { SchemaPage } from "@/pages/schema-page"
import { SettingsPage } from "@/pages/settings-page"
import { SqlEditorPage } from "@/pages/sql-editor-page"
import { TablesPage } from "@/pages/tables-page"
import type { Connection, User } from "@/types"

const ACTIVE_CONN_STORAGE_KEY = "opentrove.activeConnectionId"

function ThemedToaster() {
  const { theme } = useTheme()
  return (
    <Toaster
      theme={theme}
      position="bottom-right"
      toastOptions={{
        style: {
          borderRadius: "6px",
          fontFamily: "var(--font-sans)",
          fontSize: "13px",
        },
      }}
    />
  )
}

function Workspace({
  user,
  onUserUpdated,
  onSignedOut,
}: {
  user: User
  onUserUpdated: (user: User) => void
  onSignedOut: () => void
}) {
  const [connections, setConnections] = useState<Connection[]>([])
  const [loading, setLoading] = useState(true)
  const [defaultReadOnly, setDefaultReadOnly] = useState(true)
  const [activeId, setActiveId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(ACTIVE_CONN_STORAGE_KEY)
    } catch {
      return null
    }
  })
  const [modalOpen, setModalOpen] = useState(false)
  const [editingConnection, setEditingConnection] = useState<Connection | null>(null)

  useEffect(() => {
    let active = true
    Promise.all([api.connections.list(), api.settings.get().catch(() => null)])
      .then(([connRes, settingsRes]) => {
        if (!active) return
        setConnections(connRes.connections)
        if (settingsRes) setDefaultReadOnly(settingsRes.settings.defaultReadOnly)
        setLoading(false)
      })
      .catch(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const activeConnection = useMemo(() => {
    if (connections.length === 0) return null
    return connections.find((c) => c.id === activeId) ?? connections[0]
  }, [connections, activeId])

  function selectConnection(id: string) {
    setActiveId(id)
    try {
      localStorage.setItem(ACTIVE_CONN_STORAGE_KEY, id)
    } catch {
      // ignore
    }
  }

  function handleSaved(saved: Connection) {
    setConnections((prev) => {
      const exists = prev.some((c) => c.id === saved.id)
      return exists ? prev.map((c) => (c.id === saved.id ? saved : c)) : [...prev, saved]
    })
    selectConnection(saved.id)
  }

  function handleDeleted(id: string) {
    setConnections((prev) => prev.filter((c) => c.id !== id))
    if (activeId === id) {
      setActiveId(null)
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas text-ink">
        <div className="flex items-center gap-2.5 font-mono text-[12px] text-ink-muted">
          <BrandMark className="size-4 animate-pulse" />
          <span>LOADING WORKSPACE…</span>
        </div>
      </div>
    )
  }

  return (
    <>
      <Routes>
        <Route
          element={
            <AppShell
              user={user}
              connections={connections}
              activeConnection={activeConnection}
              onSelectConnection={selectConnection}
              onOpenNewConnection={() => {
                setEditingConnection(null)
                setModalOpen(true)
              }}
              onSignedOut={onSignedOut}
            />
          }
        >
          <Route
            index
            element={
              <OverviewPage
                connection={activeConnection}
                onOpenNewConnection={() => {
                  setEditingConnection(null)
                  setModalOpen(true)
                }}
                onEditConnection={(conn) => {
                  setEditingConnection(conn)
                  setModalOpen(true)
                }}
              />
            }
          />
          <Route
            path="tables"
            element={
              <TablesPage
                connection={activeConnection}
                onOpenNewConnection={() => {
                  setEditingConnection(null)
                  setModalOpen(true)
                }}
              />
            }
          />
          <Route
            path="schema"
            element={
              <SchemaPage
                connection={activeConnection}
                onOpenNewConnection={() => {
                  setEditingConnection(null)
                  setModalOpen(true)
                }}
              />
            }
          />
          <Route
            path="sql"
            element={
              <SqlEditorPage
                connection={activeConnection}
                onOpenNewConnection={() => {
                  setEditingConnection(null)
                  setModalOpen(true)
                }}
              />
            }
          />
          <Route
            path="activity"
            element={
              <ActivityPage
                connection={activeConnection}
                onOpenNewConnection={() => {
                  setEditingConnection(null)
                  setModalOpen(true)
                }}
              />
            }
          />
          <Route
            path="connections"
            element={
              <ConnectionsPage
                connections={connections}
                activeConnectionId={activeConnection?.id ?? null}
                onSelectConnection={selectConnection}
                onOpenNew={() => {
                  setEditingConnection(null)
                  setModalOpen(true)
                }}
                onEdit={(conn) => {
                  setEditingConnection(conn)
                  setModalOpen(true)
                }}
                onDeleted={handleDeleted}
                onUpdated={(conn) =>
                  setConnections((prev) => prev.map((c) => (c.id === conn.id ? conn : c)))
                }
              />
            }
          />
          <Route
            path="settings"
            element={
              <SettingsPage
                user={user}
                onUserUpdated={onUserUpdated}
                onSettingsUpdated={(ro) => setDefaultReadOnly(ro)}
              />
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>

      <ConnectionModal
        open={modalOpen}
        onClose={() => {
          setModalOpen(false)
          setEditingConnection(null)
        }}
        initial={editingConnection}
        defaultReadOnly={defaultReadOnly}
        onSaved={handleSaved}
      />
    </>
  )
}

function AppRouter() {
  const [status, setStatus] = useState<{
    loading: boolean
    needsSetup: boolean
    user: User | null
    error: string | null
  }>({
    loading: true,
    needsSetup: false,
    user: null,
    error: null,
  })

  useEffect(() => {
    let active = true
    api.auth
      .status()
      .then((res) => {
        if (!active) return
        setStatus({
          loading: false,
          needsSetup: res.needsSetup,
          user: res.user,
          error: null,
        })
      })
      .catch((err: unknown) => {
        if (!active) return
        setStatus({
          loading: false,
          needsSetup: false,
          user: null,
          error: err instanceof Error ? err.message : "Could not reach OpenTrove API.",
        })
      })
    return () => {
      active = false
    }
  }, [])

  if (status.loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas text-ink">
        <div className="flex items-center gap-2.5 font-mono text-[12px] text-ink-muted">
          <BrandMark className="size-4 animate-pulse" />
          <span>STARTING OPENTROVE…</span>
        </div>
      </div>
    )
  }

  if (status.error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas px-6">
        <div className="card-ring w-full max-w-[460px] rounded-[6px] bg-card p-6">
          <p className="eyebrow text-danger">API UNAVAILABLE</p>
          <h1 className="mt-2 text-[22px] font-[450] tracking-[-0.03em] text-ink">
            Cannot connect to OpenTrove backend
          </h1>
          <p className="mt-2 font-mono text-[12px] text-ink-secondary">{status.error}</p>
          <p className="mt-3 text-[13px] text-ink-muted">
            Start the server with <code className="font-mono text-ink">npm run dev</code> or{" "}
            <code className="font-mono text-ink">docker compose up</code>.
          </p>
        </div>
      </div>
    )
  }

  const handleAuthenticated = (user: User) => {
    setStatus({ loading: false, needsSetup: false, user, error: null })
  }

  const handleSignedOut = () => {
    setStatus((prev) => ({ ...prev, user: null }))
  }

  return (
    <Routes>
      <Route
        path="/login"
        element={
          status.user ? (
            <Navigate to="/" replace />
          ) : (
            <AuthPage needsSetup={status.needsSetup} onAuthenticated={handleAuthenticated} />
          )
        }
      />
      <Route
        path="/*"
        element={
          status.user ? (
            <Workspace
              user={status.user}
              onUserUpdated={(u) => setStatus((prev) => ({ ...prev, user: u }))}
              onSignedOut={handleSignedOut}
            />
          ) : (
            <Navigate to="/login" replace />
          )
        }
      />
    </Routes>
  )
}

export function App() {
  return (
    <ThemeProvider>
      <BrowserRouter>
        <ThemedToaster />
        <AppRouter />
      </BrowserRouter>
    </ThemeProvider>
  )
}
