import { useEffect, useState, type FormEvent } from "react"
import {
  Check,
  Copy,
  Globe,
  KeyRound,
  LogOut,
  RefreshCw,
  Server,
  Shield,
  Sliders,
  User as UserIcon,
} from "lucide-react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import { api } from "@/lib/api"
import { cn } from "@/lib/cn"
import type { DomainVerifyResponse, SettingsResponse, User } from "@/types"

type ProxyTab = "caddy" | "nginx" | "cloudflare"

export function SettingsPage({
  user,
  onUserUpdated,
  onSettingsUpdated,
}: {
  user: User
  onUserUpdated: (user: User) => void
  onSettingsUpdated?: (defaultReadOnly: boolean) => void
}) {
  const [data, setData] = useState<SettingsResponse | null>(null)
  const [loading, setLoading] = useState(true)

  // Profile form
  const [name, setName] = useState(user.name)
  const [email, setEmail] = useState(user.email)
  const [savingProfile, setSavingProfile] = useState(false)

  // Password form
  const [currentPassword, setCurrentPassword] = useState("")
  const [newPassword, setNewPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [revokeOthersOnChange, setRevokeOthersOnChange] = useState(true)
  const [savingPassword, setSavingPassword] = useState(false)
  const [passwordError, setPasswordError] = useState<string | null>(null)
  const [revokingSessions, setRevokingSessions] = useState(false)

  // Custom domain form
  const [customDomain, setCustomDomain] = useState("")
  const [protocol, setProtocol] = useState<"https" | "http">("https")
  const [secureCookies, setSecureCookies] = useState(false)
  const [trustProxy, setTrustProxy] = useState(true)
  const [savingDomain, setSavingDomain] = useState(false)
  const [verifyingDns, setVerifyingDns] = useState(false)
  const [dnsResult, setDnsResult] = useState<DomainVerifyResponse | null>(null)
  const [proxyTab, setProxyTab] = useState<ProxyTab>("caddy")
  const [copiedSnippet, setCopiedSnippet] = useState(false)

  // Query & safety defaults
  const [statementTimeoutMs, setStatementTimeoutMs] = useState(15_000)
  const [defaultReadOnly, setDefaultReadOnly] = useState(true)
  const [savingPrefs, setSavingPrefs] = useState(false)

  useEffect(() => {
    let active = true
    api.settings
      .get()
      .then((res) => {
        if (!active) return
        setData(res)
        setCustomDomain(res.settings.customDomain)
        setProtocol(res.settings.protocol)
        setSecureCookies(res.settings.secureCookies)
        setTrustProxy(res.settings.trustProxy)
        setStatementTimeoutMs(res.settings.statementTimeoutMs)
        setDefaultReadOnly(res.settings.defaultReadOnly)
        setLoading(false)
      })
      .catch((err: unknown) => {
        if (!active) return
        toast.error(err instanceof Error ? err.message : "Failed to load settings")
        setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault()
    setSavingProfile(true)
    try {
      const res = await api.settings.updateProfile({ name: name.trim(), email: email.trim() })
      onUserUpdated(res.user)
      toast.success("Admin profile updated")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update profile")
    } finally {
      setSavingProfile(false)
    }
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault()
    setPasswordError(null)
    if (newPassword.length < 8) {
      setPasswordError("New password must be at least 8 characters.")
      return
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("New password and confirmation do not match.")
      return
    }
    setSavingPassword(true)
    try {
      const res = await api.settings.changePassword({
        currentPassword,
        newPassword,
        revokeOtherSessions: revokeOthersOnChange,
      })
      setCurrentPassword("")
      setNewPassword("")
      setConfirmPassword("")
      if (data && res.revokedCount > 0) {
        setData({
          ...data,
          runtime: {
            ...data.runtime,
            activeSessions: Math.max(1, data.runtime.activeSessions - res.revokedCount),
          },
        })
      }
      toast.success(
        res.revokedCount > 0
          ? `Password updated · signed out ${res.revokedCount} other session(s)`
          : "Password updated",
      )
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : "Could not change password.")
    } finally {
      setSavingPassword(false)
    }
  }

  async function handleRevokeOtherSessions() {
    setRevokingSessions(true)
    try {
      const res = await api.settings.revokeOtherSessions()
      if (data) {
        setData({
          ...data,
          runtime: { ...data.runtime, activeSessions: res.activeSessions },
        })
      }
      toast.success(
        res.revokedCount > 0
          ? `Signed out ${res.revokedCount} other session(s)`
          : "No other active sessions found",
      )
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to revoke sessions")
    } finally {
      setRevokingSessions(false)
    }
  }

  async function handleSaveDomain(e: FormEvent) {
    e.preventDefault()
    setSavingDomain(true)
    try {
      const res = await api.settings.updateDomain({
        customDomain,
        protocol,
        secureCookies,
        trustProxy,
      })
      setCustomDomain(res.settings.customDomain)
      if (data) setData({ ...data, settings: res.settings })
      toast.success("Custom domain configuration saved")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save domain settings")
    } finally {
      setSavingDomain(false)
    }
  }

  async function handleVerifyDns() {
    const target = customDomain.trim()
    if (!target) {
      toast.error("Enter a domain name first (e.g. db.yourdomain.com)")
      return
    }
    setVerifyingDns(true)
    setDnsResult(null)
    try {
      const res = await api.settings.verifyDomain(target)
      setDnsResult(res)
      if (res.resolved) {
        toast.success(`DNS resolved for ${res.domain}`)
      } else {
        toast.info(`No DNS records found yet for ${res.domain}`)
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "DNS check failed")
    } finally {
      setVerifyingDns(false)
    }
  }

  async function handleSavePreferences(e: FormEvent) {
    e.preventDefault()
    setSavingPrefs(true)
    try {
      const res = await api.settings.updatePreferences({
        statementTimeoutMs,
        defaultReadOnly,
      })
      if (data) setData({ ...data, settings: res.settings })
      onSettingsUpdated?.(res.settings.defaultReadOnly)
      toast.success("Workspace defaults saved")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save preferences")
    } finally {
      setSavingPrefs(false)
    }
  }

  const displayDomain = customDomain.trim() || "db.example.com"
  const port = data?.runtime.port ?? 4000

  const proxyConfigs: Record<ProxyTab, string> = {
    caddy: `${displayDomain} {\n  reverse_proxy 127.0.0.1:${port}\n}`,
    nginx: `server {\n  listen 80;\n  server_name ${displayDomain};\n\n  location / {\n    proxy_pass http://127.0.0.1:${port};\n    proxy_http_version 1.1;\n    proxy_set_header Host $host;\n    proxy_set_header X-Real-IP $remote_addr;\n    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n    proxy_set_header X-Forwarded-Proto $scheme;\n  }\n}`,
    cloudflare: `# cloudflared tunnel ingress rule\ningress:\n  - hostname: ${displayDomain}\n    service: http://127.0.0.1:${port}\n  - service: http_status:404`,
  }

  async function copyProxySnippet() {
    try {
      await navigator.clipboard.writeText(proxyConfigs[proxyTab])
      setCopiedSnippet(true)
      setTimeout(() => setCopiedSnippet(false), 1500)
      toast.success("Reverse proxy config copied")
    } catch {
      toast.error("Clipboard unavailable")
    }
  }

  if (loading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-64" />
        <div className="grid gap-5 lg:grid-cols-2">
          <Skeleton className="h-[280px]" />
          <Skeleton className="h-[280px]" />
        </div>
        <Skeleton className="h-[340px]" />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow text-ink-muted">INSTANCE CONFIGURATION</p>
          <h1 className="mt-1.5 text-[30px] font-[450] leading-[1.1] tracking-[-1.5px] text-ink">
            Settings
          </h1>
        </div>
        {data && (
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="neutral">NODE {data.runtime.nodeVersion}</Badge>
            <Badge variant="green">
              ✓ KEY:{" "}
              {data.runtime.masterKeySource === "environment"
                ? "ENV"
                : "/DATA/.MASTER-KEY"}
            </Badge>
          </div>
        )}
      </section>

      {/* Row 1: Profile + Password */}
      <div className="grid gap-5 lg:grid-cols-2">
        {/* Admin Profile */}
        <Card className="p-5">
          <div className="flex items-center gap-2">
            <UserIcon className="size-4 text-ink-muted" strokeWidth={1.6} aria-hidden="true" />
            <p className="eyebrow text-ink-muted">ACCOUNT</p>
          </div>
          <h2 className="mt-1.5 text-[20px] font-[450] tracking-[-0.03em] text-ink">
            Administrator profile
          </h2>
          <p className="mt-1 text-[13px] text-ink-secondary">
            Update the name and email associated with your self-hosted admin account.
          </p>

          <form onSubmit={handleSaveProfile} className="mt-5 space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="settings-name">Display Name</Label>
              <Input
                id="settings-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="settings-email">Admin Email</Label>
              <Input
                id="settings-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                spellCheck={false}
                required
              />
            </div>

            <div className="flex items-center justify-between border-t border-hairline pt-4">
              <span className="font-mono text-[11px] text-ink-muted">
                {data?.runtime.activeSessions ?? 1} ACTIVE SESSION(S)
              </span>
              <Button type="submit" variant="primary" size="sm" disabled={savingProfile}>
                {savingProfile ? "Saving…" : "Save profile"}
              </Button>
            </div>
          </form>
        </Card>

        {/* Password & Sessions */}
        <Card className="p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <KeyRound className="size-4 text-ink-muted" strokeWidth={1.6} aria-hidden="true" />
              <p className="eyebrow text-ink-muted">SECURITY</p>
            </div>
            <Button
              variant="secondary"
              size="xs"
              onClick={() => void handleRevokeOtherSessions()}
              disabled={revokingSessions}
            >
              <LogOut className="size-3" strokeWidth={1.6} />
              <span>Sign out other devices</span>
            </Button>
          </div>
          <h2 className="mt-1.5 text-[20px] font-[450] tracking-[-0.03em] text-ink">
            Change password
          </h2>
          <p className="mt-1 text-[13px] text-ink-secondary">
            Passwords are salted and hashed with <code className="font-mono text-[12px]">scrypt</code>{" "}
            inside SQLite.
          </p>

          <form onSubmit={handleChangePassword} className="mt-5 space-y-3.5">
            <div className="space-y-1.5">
              <Label htmlFor="curr-pass">Current Password</Label>
              <Input
                id="curr-pass"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                autoComplete="current-password"
                required
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="new-pass">New Password</Label>
                <Input
                  id="new-pass"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  autoComplete="new-password"
                  placeholder="Min 8 characters"
                  minLength={8}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="confirm-pass">Confirm Password</Label>
                <Input
                  id="confirm-pass"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                  required
                />
              </div>
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-[13px] text-ink-secondary">
              <input
                type="checkbox"
                checked={revokeOthersOnChange}
                onChange={(e) => setRevokeOthersOnChange(e.target.checked)}
                className="size-3.5 rounded-[3px]"
              />
              <span>Sign out all other active sessions after changing password</span>
            </label>

            {passwordError && (
              <p role="alert" className="font-mono text-[12px] text-danger">
                {passwordError}
              </p>
            )}

            <div className="flex justify-end border-t border-hairline pt-3.5">
              <Button type="submit" variant="primary" size="sm" disabled={savingPassword}>
                {savingPassword ? "Updating…" : "Update password"}
              </Button>
            </div>
          </form>
        </Card>
      </div>

      {/* Row 2: Custom Domain & Reverse Proxy */}
      <Card className="p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Globe className="size-4 text-ink-muted" strokeWidth={1.6} aria-hidden="true" />
              <p className="eyebrow text-ink-muted">CUSTOM DOMAIN & HTTPS</p>
            </div>
            <h2 className="mt-1.5 text-[20px] font-[450] tracking-[-0.03em] text-ink">
              Connect a custom domain
            </h2>
            <p className="mt-1 max-w-[680px] text-[13px] text-ink-secondary">
              Point an <code className="font-mono text-[12px]">A</code>,{" "}
              <code className="font-mono text-[12px]">AAAA</code>, or{" "}
              <code className="font-mono text-[12px]">CNAME</code> record to your VPS and proxy
              HTTPS traffic to port <code className="font-mono text-[12px]">{port}</code>.
            </p>
          </div>

          {customDomain.trim() && (
            <Badge variant="neutral">
              {protocol}://{customDomain.trim()}
            </Badge>
          )}
        </div>

        <div className="mt-5 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
          {/* Domain form & DNS verifier */}
          <form onSubmit={handleSaveDomain} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-[110px_minmax(0,1fr)]">
              <div className="space-y-1.5">
                <Label htmlFor="domain-proto">Protocol</Label>
                <select
                  id="domain-proto"
                  value={protocol}
                  onChange={(e) => setProtocol(e.target.value as "https" | "http")}
                  className="ghost-ring h-9 w-full rounded-[6px] bg-card px-2.5 font-mono text-[12px] text-ink focus:outline-none focus:ring-2 focus:ring-ink/80"
                >
                  <option value="https">https://</option>
                  <option value="http">http://</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="domain-host">Domain Name</Label>
                <Input
                  id="domain-host"
                  value={customDomain}
                  onChange={(e) => setCustomDomain(e.target.value)}
                  placeholder="db.yourdomain.com"
                  spellCheck={false}
                  className="font-mono text-[13px]"
                />
              </div>
            </div>

            <div className="space-y-2.5 rounded-[6px] border border-hairline bg-canvas p-3.5">
              <label className="flex cursor-pointer items-start gap-2.5 text-[13px]">
                <input
                  type="checkbox"
                  checked={secureCookies}
                  onChange={(e) => setSecureCookies(e.target.checked)}
                  className="mt-0.5 size-3.5 rounded-[3px]"
                />
                <span>
                  <span className="font-medium text-ink">Enforce Secure cookies (HTTPS only)</span>
                  <span className="mt-0.5 block text-[12px] text-ink-muted">
                    Enable only after TLS is active on your custom domain; otherwise login cookies
                    won&apos;t send over plain HTTP.
                  </span>
                </span>
              </label>

              <label className="flex cursor-pointer items-start gap-2.5 text-[13px]">
                <input
                  type="checkbox"
                  checked={trustProxy}
                  onChange={(e) => setTrustProxy(e.target.checked)}
                  className="mt-0.5 size-3.5 rounded-[3px]"
                />
                <span>
                  <span className="font-medium text-ink">Trust reverse proxy headers</span>
                  <span className="mt-0.5 block text-[12px] text-ink-muted">
                    Respects <code className="font-mono text-[11px]">X-Forwarded-Proto</code> and{" "}
                    <code className="font-mono text-[11px]">X-Forwarded-For</code> from Caddy,
                    Nginx, or Cloudflare.
                  </span>
                </span>
              </label>
            </div>

            {dnsResult && (
              <div
                className={cn(
                  "rounded-[6px] border p-3 font-mono text-[12px] leading-[1.6]",
                  dnsResult.resolved
                    ? "border-terminal-green/30 bg-terminal-green-bg text-terminal-green"
                    : "border-hairline-strong bg-subtle text-ink-secondary",
                )}
              >
                <p>
                  {dnsResult.resolved
                    ? `✓ DNS resolved for ${dnsResult.domain}`
                    : `› No A / AAAA / CNAME records found yet for ${dnsResult.domain}`}
                </p>
                {dnsResult.records.a.length > 0 && (
                  <p className="mt-1 text-ink">A: {dnsResult.records.a.join(", ")}</p>
                )}
                {dnsResult.records.aaaa.length > 0 && (
                  <p className="text-ink">AAAA: {dnsResult.records.aaaa.join(", ")}</p>
                )}
                {dnsResult.records.cname.length > 0 && (
                  <p className="text-ink">CNAME: {dnsResult.records.cname.join(", ")}</p>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button type="submit" variant="primary" size="sm" disabled={savingDomain}>
                {savingDomain ? "Saving…" : "Save domain"}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void handleVerifyDns()}
                disabled={verifyingDns || !customDomain.trim()}
              >
                <RefreshCw
                  className={cn("size-3.5", verifyingDns && "animate-spin")}
                  strokeWidth={1.6}
                />
                <span>{verifyingDns ? "Checking DNS…" : "Verify DNS"}</span>
              </Button>
            </div>
          </form>

          {/* Ready-to-copy Reverse Proxy Config */}
          <div className="flex flex-col overflow-hidden rounded-[6px] border border-hairline bg-canvas">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-3.5 py-2.5">
              <div className="flex items-center gap-1">
                {(
                  [
                    { id: "caddy", label: "Caddy (Auto HTTPS)" },
                    { id: "nginx", label: "Nginx" },
                    { id: "cloudflare", label: "Cloudflare Tunnel" },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setProxyTab(t.id)}
                    className={cn(
                      "rounded-[4px] px-2.5 py-1 font-mono text-[11px] transition-colors",
                      proxyTab === t.id
                        ? "bg-inverted text-inverted-fg"
                        : "text-ink-muted hover:text-ink",
                    )}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <Button variant="ghost" size="xs" onClick={() => void copyProxySnippet()}>
                {copiedSnippet ? (
                  <Check className="size-3.5 text-terminal-green" />
                ) : (
                  <Copy className="size-3.5" strokeWidth={1.6} />
                )}
                <span>{copiedSnippet ? "Copied" : "Copy"}</span>
              </Button>
            </div>

            <pre className="flex-1 overflow-x-auto p-4 font-mono text-[12px] leading-[1.6] text-ink">
              <code>{proxyConfigs[proxyTab]}</code>
            </pre>
          </div>
        </div>
      </Card>

      {/* Row 3: Query & Safety Defaults + Runtime Info */}
      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="p-5">
          <div className="flex items-center gap-2">
            <Sliders className="size-4 text-ink-muted" strokeWidth={1.6} aria-hidden="true" />
            <p className="eyebrow text-ink-muted">DEFAULTS & SAFETY</p>
          </div>
          <h2 className="mt-1.5 text-[20px] font-[450] tracking-[-0.03em] text-ink">
            Query & connection defaults
          </h2>

          <form onSubmit={handleSavePreferences} className="mt-5 space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="stmt-timeout">Default SQL Statement Timeout</Label>
              <select
                id="stmt-timeout"
                value={statementTimeoutMs}
                onChange={(e) => setStatementTimeoutMs(Number(e.target.value))}
                className="ghost-ring h-9 w-full rounded-[6px] bg-card px-3 font-mono text-[12px] text-ink focus:outline-none focus:ring-2 focus:ring-ink/80"
              >
                <option value={5000}>5 seconds (strict)</option>
                <option value={15000}>15 seconds (recommended)</option>
                <option value={30000}>30 seconds</option>
                <option value={60000}>60 seconds (max)</option>
              </select>
            </div>

            <label className="flex cursor-pointer items-start gap-2.5 rounded-[6px] border border-hairline bg-canvas p-3 text-[13px]">
              <input
                type="checkbox"
                checked={defaultReadOnly}
                onChange={(e) => setDefaultReadOnly(e.target.checked)}
                className="mt-0.5 size-3.5 rounded-[3px]"
              />
              <span>
                <span className="font-medium text-ink">Default new connections to Read-Only</span>
                <span className="mt-0.5 block text-[12px] text-ink-muted">
                  Safer for production databases. You can toggle write access per connection anytime.
                </span>
              </span>
            </label>

            <div className="flex justify-end border-t border-hairline pt-4">
              <Button type="submit" variant="primary" size="sm" disabled={savingPrefs}>
                {savingPrefs ? "Saving…" : "Save defaults"}
              </Button>
            </div>
          </form>
        </Card>

        {/* Runtime Metadata */}
        <Card className="p-5">
          <div className="flex items-center gap-2">
            <Server className="size-4 text-ink-muted" strokeWidth={1.6} aria-hidden="true" />
            <p className="eyebrow text-ink-muted">SELF-HOSTED RUNTIME</p>
          </div>
          <h2 className="mt-1.5 text-[20px] font-[450] tracking-[-0.03em] text-ink">
            Instance diagnostics
          </h2>
          <p className="mt-1 text-[13px] text-ink-secondary">
            All OpenTrove metadata lives in one directory for effortless backups.
          </p>

          {data && (
            <dl className="mt-5 divide-y divide-hairline rounded-[6px] border border-hairline bg-canvas font-mono text-[12px]">
              <div className="flex items-center justify-between gap-4 px-3.5 py-2.5">
                <dt className="text-ink-muted">DATA VOLUME</dt>
                <dd className="truncate text-ink" title={data.runtime.dataDir}>
                  {data.runtime.dataDir}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 px-3.5 py-2.5">
                <dt className="text-ink-muted">LISTEN PORT</dt>
                <dd className="text-ink">:{data.runtime.port}</dd>
              </div>
              <div className="flex items-center justify-between gap-4 px-3.5 py-2.5">
                <dt className="text-ink-muted">MASTER KEY</dt>
                <dd className="flex items-center gap-1.5 text-terminal-green">
                  <Shield className="size-3" />
                  {data.runtime.masterKeySource === "environment"
                    ? "OPENTROVE_MASTER_KEY"
                    : ".master-key (0600)"}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 px-3.5 py-2.5">
                <dt className="text-ink-muted">SAVED DATABASES</dt>
                <dd className="text-ink">{data.runtime.connectionsCount}</dd>
              </div>
              <div className="flex items-center justify-between gap-4 px-3.5 py-2.5">
                <dt className="text-ink-muted">ACTIVE SESSIONS</dt>
                <dd className="text-ink">{data.runtime.activeSessions}</dd>
              </div>
            </dl>
          )}
        </Card>
      </div>
    </div>
  )
}
