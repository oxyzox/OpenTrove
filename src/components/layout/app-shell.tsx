import { useEffect, useMemo, useRef, useState } from "react"
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom"
import {
  Activity,
  Check,
  ChevronDown,
  Database,
  LayoutDashboard,
  LogOut,
  Moon,
  Network,
  Plus,
  Search,
  Settings,
  Sun,
  Table2,
  TerminalSquare,
  X,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { BrandMark } from "@/components/ui/brand-mark"
import { api } from "@/lib/api"
import { cn } from "@/lib/cn"
import { formatBytes, formatCount } from "@/lib/format"
import { useTheme } from "@/lib/theme"
import type { Connection, TableSummary, User } from "@/types"

const navItems = [
  { label: "Overview", to: "/", icon: LayoutDashboard },
  { label: "Tables", to: "/tables", icon: Table2 },
  { label: "Schema", to: "/schema", icon: Network },
  { label: "SQL", to: "/sql", icon: TerminalSquare },
  { label: "Activity", to: "/activity", icon: Activity },
  { label: "Connections", to: "/connections", icon: Database },
]

interface PaletteItem {
  id: string
  group: "Tables" | "Navigation" | "Databases" | "Actions"
  label: string
  meta?: string
  icon: typeof Table2
  onSelect: () => void
}

export function AppShell({
  user,
  connections,
  activeConnection,
  onSelectConnection,
  onOpenNewConnection,
  onSignedOut,
}: {
  user: User
  connections: Connection[]
  activeConnection: Connection | null
  onSelectConnection: (id: string) => void
  onOpenNewConnection: () => void
  onSignedOut: () => void
}) {
  const navigate = useNavigate()
  const location = useLocation()
  const { theme, toggleTheme } = useTheme()
  const [connOpen, setConnOpen] = useState(false)
  const [userOpen, setUserOpen] = useState(false)
  const [cmdQuery, setCmdQuery] = useState("")
  const [activeIndex, setActiveIndex] = useState(0)
  const [paletteTables, setPaletteTables] = useState<TableSummary[]>([])
  const connRef = useRef<HTMLDivElement>(null)
  const userRef = useRef<HTMLDivElement>(null)
  const cmdDialogRef = useRef<HTMLDialogElement>(null)
  const cmdInputRef = useRef<HTMLInputElement>(null)

  const openCmd = () => {
    setCmdQuery("")
    setActiveIndex(0)
    cmdDialogRef.current?.showModal()
    requestAnimationFrame(() => cmdInputRef.current?.focus())
    if (activeConnection) {
      api.db
        .tables(activeConnection.id)
        .then((r) => setPaletteTables(r.tables))
        .catch(() => setPaletteTables([]))
    } else {
      setPaletteTables([])
    }
  }

  const closeCmd = () => {
    cmdDialogRef.current?.close()
  }

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (connRef.current && !connRef.current.contains(e.target as Node)) {
        setConnOpen(false)
      }
      if (userRef.current && !userRef.current.contains(e.target as Node)) {
        setUserOpen(false)
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setConnOpen(false)
        setUserOpen(false)
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        if (cmdDialogRef.current?.open) closeCmd()
        else openCmd()
      }
    }
    document.addEventListener("mousedown", handleOutside)
    document.addEventListener("keydown", handleKey)
    return () => {
      document.removeEventListener("mousedown", handleOutside)
      document.removeEventListener("keydown", handleKey)
    }
  })

  const paletteItems = useMemo<PaletteItem[]>(() => {
    const q = cmdQuery.trim().toLowerCase()
    const items: PaletteItem[] = []

    for (const t of paletteTables) {
      const full = `${t.schema}.${t.name}`
      if (!q || full.toLowerCase().includes(q)) {
        items.push({
          id: `tbl-${full}`,
          group: "Tables",
          label: full,
          meta: `~${formatCount(t.rowEstimate)} rows · ${formatBytes(t.totalBytes)}`,
          icon: Table2,
          onSelect: () => {
            closeCmd()
            navigate(
              `/tables?schema=${encodeURIComponent(t.schema)}&table=${encodeURIComponent(t.name)}`,
            )
          },
        })
      }
    }

    const allPages = [...navItems, { label: "Settings", to: "/settings", icon: Settings }]
    for (const p of allPages) {
      if (!q || p.label.toLowerCase().includes(q)) {
        items.push({
          id: `nav-${p.to}`,
          group: "Navigation",
          label: p.label,
          meta: p.to,
          icon: p.icon,
          onSelect: () => {
            closeCmd()
            navigate(p.to)
          },
        })
      }
    }

    for (const c of connections) {
      if (
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.database.toLowerCase().includes(q) ||
        c.host.toLowerCase().includes(q)
      ) {
        items.push({
          id: `db-${c.id}`,
          group: "Databases",
          label: c.name,
          meta: `${c.database} · ${c.readOnly ? "RO" : "RW"}`,
          icon: Database,
          onSelect: () => {
            onSelectConnection(c.id)
            closeCmd()
          },
        })
      }
    }

    const actions: PaletteItem[] = [
      {
        id: "act-add-db",
        group: "Actions",
        label: "Connect new PostgreSQL database",
        icon: Plus,
        onSelect: () => {
          closeCmd()
          onOpenNewConnection()
        },
      },
      {
        id: "act-theme",
        group: "Actions",
        label: `Switch to ${theme === "light" ? "dark" : "light"} monochrome theme`,
        icon: theme === "light" ? Moon : Sun,
        onSelect: () => {
          toggleTheme()
          closeCmd()
        },
      },
    ]

    for (const act of actions) {
      if (!q || act.label.toLowerCase().includes(q)) items.push(act)
    }

    return items
  }, [cmdQuery, paletteTables, connections, theme, navigate, onSelectConnection, onOpenNewConnection, toggleTheme])

  const clampedIndex = paletteItems.length > 0 ? Math.min(activeIndex, paletteItems.length - 1) : 0

  async function handleSignOut() {
    setUserOpen(false)
    await api.auth.logout().catch(() => {})
    onSignedOut()
    navigate("/login", { replace: true })
  }

  const onSettings = location.pathname === "/settings"

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      {/* 64px sticky top bar */}
      <header className="sticky top-0 z-30 h-16 shrink-0 border-b border-hairline bg-canvas/85 backdrop-blur-xl">
        <div className="mx-auto flex h-full max-w-[1280px] items-center justify-between gap-3 px-5 sm:px-8">
          {/* Left: OpenTrove Hex Mark + Connection Switcher */}
          <div className="flex min-w-0 items-center gap-2.5">
            <NavLink
              to="/"
              className="flex shrink-0 items-center gap-2 rounded-[6px] transition-opacity hover:opacity-75"
            >
              <BrandMark className="size-5" />
              <span className="text-[14px] font-medium tracking-[-0.02em] text-ink">
                OpenTrove
              </span>
            </NavLink>

            <span className="text-hairline-strong" aria-hidden="true">
              /
            </span>

            <div className="relative" ref={connRef}>
              <button
                type="button"
                onClick={() => setConnOpen((o) => !o)}
                aria-expanded={connOpen}
                aria-haspopup="menu"
                className="ghost-ring flex h-8 max-w-[190px] items-center gap-2 rounded-[6px] bg-card px-2.5 text-left text-[13px] text-ink transition-shadow hover:ghost-ring-strong"
              >
                <span
                  className={cn(
                    "size-1.5 shrink-0 rounded-full",
                    activeConnection ? "bg-terminal-green" : "bg-ink-subtle",
                  )}
                  aria-hidden="true"
                />
                <span className="truncate font-mono text-[12px]">
                  {activeConnection ? activeConnection.name : "No database"}
                </span>
                {activeConnection && (
                  <span className="hidden rounded-[2px] bg-subtle px-1 py-0.5 font-mono text-[10px] uppercase tracking-[0.06em] text-ink-muted sm:inline">
                    {activeConnection.readOnly ? "RO" : "RW"}
                  </span>
                )}
                <ChevronDown
                  className={cn(
                    "size-3.5 shrink-0 text-ink-muted transition-transform duration-150",
                    connOpen && "rotate-180",
                  )}
                  strokeWidth={1.6}
                  aria-hidden="true"
                />
              </button>

              {connOpen && (
                <div
                  role="menu"
                  className="card-ring absolute left-0 top-[calc(100%+6px)] z-40 w-[290px] rounded-[6px] bg-card p-1.5"
                >
                  <p className="eyebrow px-2.5 py-1.5 text-ink-muted">
                    Saved Connections ({connections.length})
                  </p>
                  {connections.length === 0 ? (
                    <p className="px-2.5 py-3 text-[13px] text-ink-muted">
                      No PostgreSQL databases saved yet.
                    </p>
                  ) : (
                    <ul className="max-h-[240px] space-y-0.5 overflow-y-auto">
                      {connections.map((conn) => {
                        const selected = conn.id === activeConnection?.id
                        return (
                          <li key={conn.id}>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                onSelectConnection(conn.id)
                                setConnOpen(false)
                              }}
                              className={cn(
                                "flex w-full items-center justify-between gap-2 rounded-[4px] px-2.5 py-2 text-left transition-colors hover:bg-subtle",
                                selected && "bg-subtle",
                              )}
                            >
                              <div className="min-w-0">
                                <p className="truncate text-[13px] font-medium text-ink">
                                  {conn.name}
                                </p>
                                <p className="truncate font-mono text-[11px] text-ink-muted">
                                  {conn.host}:{conn.port}/{conn.database}
                                </p>
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5">
                                <span className="font-mono text-[10px] uppercase text-ink-muted">
                                  {conn.readOnly ? "RO" : "RW"}
                                </span>
                                {selected && (
                                  <Check
                                    className="size-3.5 text-terminal-green"
                                    strokeWidth={2}
                                    aria-hidden="true"
                                  />
                                )}
                              </div>
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                  )}

                  <div className="mt-1 border-t border-hairline pt-1">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setConnOpen(false)
                        onOpenNewConnection()
                      }}
                      className="flex w-full items-center gap-2 rounded-[4px] px-2.5 py-2 text-[13px] text-ink transition-colors hover:bg-subtle"
                    >
                      <Plus className="size-3.5" strokeWidth={1.7} aria-hidden="true" />
                      <span>Add PostgreSQL connection</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Center: Clean monochrome nav */}
          <nav className="hidden items-center gap-4 lg:flex" aria-label="Main navigation">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === "/"}
                className={({ isActive }) =>
                  cn(
                    "relative whitespace-nowrap py-1 text-[13.5px] font-normal transition-colors duration-150",
                    isActive
                      ? "text-ink after:absolute after:inset-x-0 after:-bottom-[21px] after:h-[2px] after:bg-ink after:content-['']"
                      : "text-ink-muted hover:text-ink",
                  )
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          {/* Right: Polished Search Bar + Settings + Theme + User pill */}
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={openCmd}
              aria-label="Search tables, pages, and databases"
              className="ghost-ring group hidden h-8 w-[160px] items-center justify-between gap-2 rounded-[6px] bg-card px-2.5 text-[12.5px] text-ink-muted transition-all hover:ghost-ring-strong hover:text-ink sm:flex xl:w-[204px]"
            >
              <span className="flex min-w-0 items-center gap-2">
                <Search
                  className="size-3.5 shrink-0 text-ink-subtle transition-colors group-hover:text-ink"
                  strokeWidth={1.7}
                  aria-hidden="true"
                />
                <span className="truncate">Search…</span>
              </span>
              <span className="flex shrink-0 items-center gap-0.5">
                <kbd className="ghost-ring rounded-[3px] bg-canvas px-1 py-0.5 font-mono text-[10px] leading-none text-ink-muted">
                  ⌘
                </kbd>
                <kbd className="ghost-ring rounded-[3px] bg-canvas px-1 py-0.5 font-mono text-[10px] leading-none text-ink-muted">
                  K
                </kbd>
              </span>
            </button>

            <button
              type="button"
              onClick={openCmd}
              aria-label="Open search"
              className="ghost-ring flex size-8 items-center justify-center rounded-[6px] bg-card text-ink-secondary transition-colors hover:text-ink sm:hidden"
            >
              <Search className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => navigate("/settings")}
              aria-label="Instance settings"
              title="Settings"
              className={cn(
                "ghost-ring flex size-8 items-center justify-center rounded-[6px] transition-colors",
                onSettings
                  ? "bg-inverted text-inverted-fg"
                  : "bg-card text-ink-secondary hover:ghost-ring-strong hover:text-ink",
              )}
            >
              <Settings className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === "light" ? "dark" : "light"} mode`}
              title={`Switch to ${theme === "light" ? "dark" : "light"} mode`}
              className="ghost-ring flex size-8 items-center justify-center rounded-[6px] bg-card text-ink-secondary transition-colors hover:ghost-ring-strong hover:text-ink"
            >
              {theme === "light" ? (
                <Moon className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
              ) : (
                <Sun className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
              )}
            </button>

            <div className="relative" ref={userRef}>
              <button
                type="button"
                onClick={() => setUserOpen((o) => !o)}
                aria-expanded={userOpen}
                aria-haspopup="menu"
                className="ghost-ring flex h-8 items-center gap-2 rounded-full bg-card px-3 text-[13px] text-ink transition-shadow hover:ghost-ring-strong"
              >
                <span className="max-w-[100px] truncate">{user.name}</span>
                <ChevronDown className="size-3 text-ink-muted" strokeWidth={1.6} aria-hidden="true" />
              </button>

              {userOpen && (
                <div
                  role="menu"
                  className="card-ring absolute right-0 top-[calc(100%+6px)] z-40 w-[230px] rounded-[6px] bg-card p-1.5"
                >
                  <div className="px-2.5 py-2">
                    <p className="text-[13px] font-medium text-ink">{user.name}</p>
                    <p className="mt-0.5 truncate font-mono text-[11px] text-ink-muted">
                      {user.email}
                    </p>
                    <Badge variant="neutral" className="mt-2">
                      Admin
                    </Badge>
                  </div>
                  <div className="mt-1 border-t border-hairline pt-1">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setUserOpen(false)
                        navigate("/settings")
                      }}
                      className="flex w-full items-center gap-2 rounded-[4px] px-2.5 py-2 text-[13px] text-ink transition-colors hover:bg-subtle"
                    >
                      <Settings className="size-3.5 text-ink-muted" strokeWidth={1.6} aria-hidden="true" />
                      <span>Settings</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => void handleSignOut()}
                      className="flex w-full items-center gap-2 rounded-[4px] px-2.5 py-2 text-[13px] text-danger transition-colors hover:bg-danger-bg"
                    >
                      <LogOut className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                      <span>Sign out</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-[1280px] flex-1 px-5 pb-20 pt-8 sm:px-8 lg:pb-12">
        <Outlet />
      </main>

      {/* Mobile / tablet bottom nav */}
      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-30 flex items-center justify-around border-t border-hairline bg-canvas/95 px-2 py-2 backdrop-blur-md lg:hidden"
      >
        {navItems.map((item) => {
          const Icon = item.icon
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === "/"}
              className={({ isActive }) =>
                cn(
                  "flex min-w-[52px] flex-col items-center gap-1 rounded-[4px] px-1.5 py-1 font-mono text-[10px] uppercase tracking-[0.04em]",
                  isActive ? "text-ink" : "text-ink-muted",
                )
              }
            >
              <Icon className="size-4" strokeWidth={1.6} aria-hidden="true" />
              <span>{item.label.split(" ")[0]}</span>
            </NavLink>
          )
        })}
      </nav>

      {/* Keyboard-Navigable Command Palette (<dialog>) */}
      <dialog
        ref={cmdDialogRef}
        onClick={(e) => {
          if (e.target === cmdDialogRef.current) closeCmd()
        }}
        className="card-ring m-auto w-[calc(100%-32px)] max-w-[560px] rounded-[6px] bg-card p-0 text-ink"
      >
        <div className="flex items-center gap-3 border-b border-hairline px-4 py-3">
          <Search className="size-4 shrink-0 text-ink-muted" strokeWidth={1.6} />
          <input
            ref={cmdInputRef}
            value={cmdQuery}
            onChange={(e) => {
              setCmdQuery(e.target.value)
              setActiveIndex(0)
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault()
                setActiveIndex((i) =>
                  paletteItems.length ? (i + 1) % paletteItems.length : 0,
                )
              } else if (e.key === "ArrowUp") {
                e.preventDefault()
                setActiveIndex((i) =>
                  paletteItems.length
                    ? (i - 1 + paletteItems.length) % paletteItems.length
                    : 0,
                )
              } else if (e.key === "Enter" && paletteItems[clampedIndex]) {
                e.preventDefault()
                paletteItems[clampedIndex].onSelect()
              }
            }}
            placeholder={
              activeConnection
                ? `Search tables in ${activeConnection.database}, pages, or commands…`
                : "Search pages, databases, or commands…"
            }
            aria-label="Command palette search"
            className="w-full bg-transparent text-[14px] text-ink placeholder:text-ink-subtle focus:outline-none"
          />
          <button
            type="button"
            onClick={closeCmd}
            aria-label="Close search"
            className="flex size-7 shrink-0 items-center justify-center rounded-[4px] text-ink-muted hover:bg-subtle hover:text-ink"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="max-h-[380px] overflow-y-auto p-2">
          {paletteItems.length === 0 ? (
            <p className="py-10 text-center font-mono text-[12px] text-ink-muted">
              No matching tables, pages, or actions for “{cmdQuery}”.
            </p>
          ) : (
            (["Tables", "Navigation", "Databases", "Actions"] as const).map((group) => {
              const groupItems = paletteItems
                .map((item, globalIdx) => ({ item, globalIdx }))
                .filter(({ item }) => item.group === group)
              if (groupItems.length === 0) return null
              return (
                <div key={group} className="mb-2 last:mb-0">
                  <p className="eyebrow px-2.5 pb-1 pt-1.5 text-ink-muted">{group}</p>
                  <ul className="space-y-0.5">
                    {groupItems.map(({ item, globalIdx }) => {
                      const Icon = item.icon
                      const isHighlighted = globalIdx === clampedIndex
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            onMouseEnter={() => setActiveIndex(globalIdx)}
                            onClick={item.onSelect}
                            className={cn(
                              "flex w-full items-center justify-between gap-3 rounded-[4px] px-2.5 py-2 text-left text-[13px] transition-colors",
                              isHighlighted
                                ? "bg-inverted text-inverted-fg"
                                : "text-ink hover:bg-subtle",
                            )}
                          >
                            <span className="flex min-w-0 items-center gap-2.5">
                              <Icon
                                className={cn(
                                  "size-3.5 shrink-0",
                                  isHighlighted ? "text-inverted-fg" : "text-ink-muted",
                                )}
                                strokeWidth={1.6}
                              />
                              <span
                                className={cn(
                                  "truncate",
                                  item.group === "Tables" && "font-mono text-[12px]",
                                )}
                              >
                                {item.label}
                              </span>
                            </span>
                            {item.meta && (
                              <span
                                className={cn(
                                  "shrink-0 font-mono text-[11px] tabular-nums",
                                  isHighlighted ? "opacity-75" : "text-ink-muted",
                                )}
                              >
                                {item.meta}
                              </span>
                            )}
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              )
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-hairline bg-canvas px-4 py-2 font-mono text-[10px] text-ink-muted">
          <span>↑↓ NAVIGATE · ↵ SELECT · ESC CLOSE</span>
          {activeConnection && <span>ACTIVE: {activeConnection.name.toUpperCase()}</span>}
        </div>
      </dialog>
    </div>
  )
}
