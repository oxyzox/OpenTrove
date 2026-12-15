import { useState, type FormEvent } from "react"
import { Check, Eye, EyeOff, Info, PlugZap } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Modal } from "@/components/ui/modal"
import { api } from "@/lib/api"
import { cn } from "@/lib/cn"
import type { Connection, SslMode } from "@/types"

const CLOUD_HOST_RE =
  /\.(supabase\.(co|com)|neon\.tech|rds\.amazonaws\.com|render\.com|railway\.app|rlwy\.net|aivencloud\.com|cockroachlabs\.cloud|database\.azure\.com|tembo\.io)$/i

interface ConnectionModalProps {
  open: boolean
  onClose: () => void
  initial?: Connection | null
  defaultReadOnly?: boolean
  onSaved: (connection: Connection) => void
}

export function ConnectionModal({
  open,
  onClose,
  initial,
  defaultReadOnly = true,
  onSaved,
}: ConnectionModalProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      eyebrow={initial ? "EDIT CONNECTION" : "NEW POSTGRESQL CONNECTION"}
      title={initial ? `Configure ${initial.name}` : "Connect a PostgreSQL database"}
      className="max-w-[560px]"
    >
      <ConnectionModalForm
        key={initial?.id ?? "new"}
        initial={initial ?? null}
        defaultReadOnly={defaultReadOnly}
        onClose={onClose}
        onSaved={onSaved}
      />
    </Modal>
  )
}

function ConnectionModalForm({
  initial,
  defaultReadOnly,
  onClose,
  onSaved,
}: {
  initial: Connection | null
  defaultReadOnly: boolean
  onClose: () => void
  onSaved: (connection: Connection) => void
}) {
  const [inputMode, setInputMode] = useState<"url" | "fields">("url")
  const [name, setName] = useState(initial?.name ?? "")
  const [url, setUrl] = useState("")
  const [showUrl, setShowUrl] = useState(false)

  // Manual fields mode
  const [host, setHost] = useState(initial?.host ?? "localhost")
  const [port, setPort] = useState(String(initial?.port ?? 5432))
  const [database, setDatabase] = useState(initial?.database ?? "postgres")
  const [username, setUsername] = useState(initial?.username ?? "postgres")
  const [password, setPassword] = useState("")

  const [sslMode, setSslMode] = useState<SslMode>(initial?.sslMode ?? "disable")
  const [readOnly, setReadOnly] = useState<boolean>(initial?.readOnly ?? defaultReadOnly)

  const [testing, setTesting] = useState(false)
  const [testInfo, setTestInfo] = useState<{
    ok: boolean
    text: string
  } | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function buildEffectiveUrl(): string {
    if (inputMode === "url") return url.trim()
    if (!host.trim()) return ""
    const userPart = encodeURIComponent(username.trim() || "postgres")
    const passPart = password ? `:${encodeURIComponent(password)}` : ""
    const portPart = port.trim() ? `:${port.trim()}` : ":5432"
    const dbPart = encodeURIComponent(database.trim() || "postgres")
    return `postgresql://${userPart}${passPart}@${host.trim()}${portPart}/${dbPart}`
  }

  function handleUrlChange(nextUrl: string) {
    setUrl(nextUrl)
    try {
      const parsed = new URL(nextUrl.trim())
      if (parsed.protocol === "postgres:" || parsed.protocol === "postgresql:") {
        const paramSsl = (parsed.searchParams.get("sslmode") || "").toLowerCase()
        if (paramSsl === "disable") setSslMode("disable")
        else if (paramSsl === "verify-full" || paramSsl === "verify-ca") setSslMode("verify-full")
        else if (paramSsl === "require" || paramSsl === "prefer") setSslMode("require")
        else if (CLOUD_HOST_RE.test(parsed.hostname)) setSslMode("require")

        if (!name.trim() && parsed.hostname) {
          const dbName = parsed.pathname.replace(/^\//, "") || "postgres"
          const shortHost = parsed.hostname.split(".")[0]
          setName(shortHost === "localhost" ? dbName : `${shortHost}/${dbName}`)
        }
      }
    } catch {
      // Wait until URL is valid
    }
  }

  function handleHostChange(nextHost: string) {
    setHost(nextHost)
    if (CLOUD_HOST_RE.test(nextHost.trim()) && sslMode === "disable") {
      setSslMode("require")
    }
  }

  const effectiveUrl = buildEffectiveUrl()
  const isDirectSupabase =
    /(?:^|@|\b)db\.[a-z0-9]+\.supabase\.co/i.test(effectiveUrl) ||
    /^db\.[a-z0-9]+\.supabase\.co$/i.test(host.trim())

  async function handleTest() {
    setTesting(true)
    setTestInfo(null)
    setError(null)
    try {
      const res =
        !effectiveUrl && initial
          ? await api.connections.testSaved(initial.id)
          : await api.connections.test({ url: effectiveUrl, sslMode })
      setTestInfo({
        ok: true,
        text: `✓ Connected to ${res.database} (${res.version}) in ${res.latencyMs}ms`,
      })
    } catch (err) {
      setTestInfo({
        ok: false,
        text: err instanceof Error ? err.message : "Connection failed.",
      })
    } finally {
      setTesting(false)
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (!name.trim()) {
      setError("Connection name is required.")
      return
    }
    if (!initial && !effectiveUrl) {
      setError("Enter a PostgreSQL connection URL or fill in the connection fields.")
      return
    }

    setSaving(true)
    try {
      const urlToSave =
        inputMode === "fields" && initial && !password
          ? undefined
          : effectiveUrl || undefined

      const result = initial
        ? await api.connections.update(initial.id, {
            name: name.trim(),
            url: urlToSave,
            sslMode,
            readOnly,
          })
        : await api.connections.create({
            name: name.trim(),
            url: effectiveUrl,
            sslMode,
            readOnly,
          })
      toast.success(initial ? "Connection updated" : "Database connected")
      onSaved(result.connection)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save connection.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="flex items-end justify-between gap-3">
        <div className="flex-1 space-y-1.5">
          <Label htmlFor="conn-name">Connection Name</Label>
          <Input
            id="conn-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Production Primary"
            required
          />
        </div>

        <div className="space-y-1.5">
          <Label>Input Mode</Label>
          <div className="ghost-ring grid h-9 grid-cols-2 rounded-[6px] bg-canvas p-0.5">
            <button
              type="button"
              onClick={() => setInputMode("url")}
              className={cn(
                "rounded-[4px] px-2.5 font-mono text-[11px] uppercase tracking-[0.06em] transition-colors",
                inputMode === "url"
                  ? "bg-inverted text-inverted-fg"
                  : "text-ink-muted hover:text-ink",
              )}
            >
              URL
            </button>
            <button
              type="button"
              onClick={() => setInputMode("fields")}
              className={cn(
                "rounded-[4px] px-2.5 font-mono text-[11px] uppercase tracking-[0.06em] transition-colors",
                inputMode === "fields"
                  ? "bg-inverted text-inverted-fg"
                  : "text-ink-muted hover:text-ink",
              )}
            >
              Fields
            </button>
          </div>
        </div>
      </div>

      {inputMode === "url" ? (
        <div className="space-y-1.5">
          <Label htmlFor="conn-url">
            PostgreSQL Connection URL {initial ? "(optional — keep existing if blank)" : ""}
          </Label>
          <div className="relative">
            <Input
              id="conn-url"
              type={showUrl ? "text" : "password"}
              value={url}
              onChange={(e) => handleUrlChange(e.target.value)}
              placeholder="postgresql://postgres:password@host:5432/postgres"
              spellCheck={false}
              autoComplete="off"
              className="pr-10 font-mono text-[12px]"
              required={!initial}
            />
            <button
              type="button"
              onClick={() => setShowUrl((v) => !v)}
              aria-label={showUrl ? "Hide connection URL" : "Show connection URL"}
              className="absolute right-1 top-0.5 flex size-8 items-center justify-center rounded-[4px] text-ink-muted hover:text-ink"
            >
              {showUrl ? (
                <EyeOff className="size-4" strokeWidth={1.6} />
              ) : (
                <Eye className="size-4" strokeWidth={1.6} />
              )}
            </button>
          </div>
          <p className="text-[12px] text-ink-muted">
            Encrypted with AES-256-GCM on the server. Credentials never return to the browser.
          </p>
        </div>
      ) : (
        <div className="space-y-3 rounded-[6px] border border-hairline bg-canvas p-3.5">
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_100px]">
            <div className="space-y-1">
              <Label htmlFor="field-host">Host</Label>
              <Input
                id="field-host"
                value={host}
                onChange={(e) => handleHostChange(e.target.value)}
                placeholder="db.example.com"
                className="font-mono text-[12px]"
                required
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="field-port">Port</Label>
              <Input
                id="field-port"
                value={port}
                onChange={(e) => setPort(e.target.value)}
                placeholder="5432"
                className="font-mono text-[12px]"
                required
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor="field-db">Database</Label>
              <Input
                id="field-db"
                value={database}
                onChange={(e) => setDatabase(e.target.value)}
                placeholder="postgres"
                className="font-mono text-[12px]"
                required
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="field-user">Username</Label>
              <Input
                id="field-user"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="postgres"
                className="font-mono text-[12px]"
                required
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="field-pass">Password</Label>
              <Input
                id="field-pass"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={initial ? "••••••••" : "password"}
                className="font-mono text-[12px]"
                required={!initial}
              />
            </div>
          </div>
        </div>
      )}

      {isDirectSupabase && (
        <div className="flex items-start gap-2.5 rounded-[6px] border border-hairline-strong bg-subtle px-3 py-2.5 text-[12px] leading-[1.5] text-ink-secondary">
          <Info className="mt-0.5 size-4 shrink-0 text-ink" strokeWidth={1.6} />
          <p>
            Supabase direct hosts (<code className="font-mono text-ink">db.*.supabase.co</code>)
            use IPv6 only. If your machine or VPS doesn&apos;t have IPv6 routing, use the{" "}
            <strong className="font-medium text-ink">Session Pooler</strong> URL (
            <code className="font-mono text-ink">*.pooler.supabase.com</code>) from Supabase
            Connect instead.
          </p>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="conn-ssl">SSL Mode</Label>
          <select
            id="conn-ssl"
            value={sslMode}
            onChange={(e) => setSslMode(e.target.value as SslMode)}
            className="ghost-ring h-9 w-full rounded-[6px] bg-card px-3 font-mono text-[12px] text-ink focus:outline-none focus:ring-2 focus:ring-ink/80"
          >
            <option value="disable">disable (local / Docker)</option>
            <option value="require">require (cloud / TLS)</option>
            <option value="verify-full">verify-full (strict CA)</option>
          </select>
        </div>

        <div className="space-y-1.5">
          <Label>Access Mode</Label>
          <div className="ghost-ring grid h-9 grid-cols-2 rounded-[6px] bg-canvas p-0.5">
            <button
              type="button"
              onClick={() => setReadOnly(true)}
              aria-pressed={readOnly}
              className={cn(
                "rounded-[4px] font-mono text-[11px] uppercase tracking-[0.06em] transition-colors",
                readOnly
                  ? "bg-inverted text-inverted-fg"
                  : "text-ink-muted hover:text-ink",
              )}
            >
              Read-only
            </button>
            <button
              type="button"
              onClick={() => setReadOnly(false)}
              aria-pressed={!readOnly}
              className={cn(
                "rounded-[4px] font-mono text-[11px] uppercase tracking-[0.06em] transition-colors",
                !readOnly
                  ? "bg-inverted text-inverted-fg"
                  : "text-ink-muted hover:text-ink",
              )}
            >
              Read / Write
            </button>
          </div>
        </div>
      </div>

      {testInfo && (
        <div
          className={cn(
            "rounded-[6px] border px-3 py-2.5 font-mono text-[12px] leading-[1.55]",
            testInfo.ok
              ? "border-terminal-green/30 bg-terminal-green-bg text-terminal-green"
              : "border-danger/30 bg-danger-bg text-danger",
          )}
        >
          {testInfo.text}
        </div>
      )}

      {error && (
        <p role="alert" className="font-mono text-[12px] text-danger">
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-4">
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void handleTest()}
          disabled={testing || (!effectiveUrl && !initial)}
        >
          <PlugZap className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
          <span>{testing ? "Testing…" : "Test connection"}</span>
        </Button>

        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="sm" disabled={saving}>
            <Check className="size-3.5" strokeWidth={1.7} aria-hidden="true" />
            <span>{saving ? "Saving…" : initial ? "Save changes" : "Add database"}</span>
          </Button>
        </div>
      </div>
    </form>
  )
}
