import { useState, type FormEvent } from "react"
import { ArrowRight, Eye, EyeOff, Moon, Sun } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { BrandMark } from "@/components/ui/brand-mark"
import { api } from "@/lib/api"
import { useTheme } from "@/lib/theme"
import type { User } from "@/types"

export function AuthPage({
  needsSetup,
  onAuthenticated,
}: {
  needsSetup: boolean
  onAuthenticated: (user: User) => void
}) {
  const { theme, toggleTheme } = useTheme()
  const [name, setName] = useState("")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setPending(true)
    try {
      const res = needsSetup
        ? await api.auth.setup({ name: name.trim(), email: email.trim(), password })
        : await api.auth.login({ email: email.trim(), password })
      onAuthenticated(res.user)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed.")
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      {/* Sticky 64px top bar */}
      <header className="sticky top-0 z-20 h-16 bg-canvas/85 backdrop-blur-xl">
        <div className="mx-auto flex h-full max-w-[1280px] items-center justify-between px-5 sm:px-8">
          <div className="flex items-center gap-2.5">
            <BrandMark className="size-5" />
            <span className="text-[14px] font-medium tracking-[-0.02em] text-ink">
              OpenTrove
            </span>
          </div>

          <div className="flex items-center gap-4">
            <span className="eyebrow hidden text-ink-muted sm:inline">
              SELF-HOSTED · MIT LICENSED
            </span>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === "light" ? "dark" : "light"} mode`}
              className="ghost-ring flex size-8 items-center justify-center rounded-[6px] bg-card text-ink-secondary transition-colors hover:text-ink"
            >
              {theme === "light" ? (
                <Moon className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
              ) : (
                <Sun className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main asymmetric Vercel-inspired composition */}
      <main className="mx-auto grid w-full max-w-[1280px] flex-1 items-center gap-12 px-5 py-12 sm:px-8 lg:grid-cols-[minmax(0,1.25fr)_400px] lg:gap-20 lg:py-20">
        <section className="min-w-0">
          <div className="flex items-center justify-between gap-4">
            <p className="eyebrow text-ink">POSTGRESQL STUDIO · LOCAL FIRST</p>
            <BrandMark className="hidden size-8 sm:block" />
          </div>

          <h1 className="mt-5 text-[42px] font-[450] leading-[1.02] tracking-[-0.055em] text-ink sm:text-[56px] sm:leading-[1.0] sm:tracking-[-3.36px]">
            Inspect, query, and
            <br />
            manage PostgreSQL.
          </h1>

          <p className="mt-6 max-w-[520px] text-[16px] leading-[1.5] text-ink-secondary">
            An independent, lightweight PostgreSQL dashboard you host on your own VPS.
            Connect multiple instances, browse tables, run safe queries, and monitor live
            activity without exposing credentials to the browser.
          </p>

          {/* CLI Output Panel — Vercel's signature terminal-as-UI proof */}
          <Card className="mt-10 p-4 font-mono text-[12px] leading-[1.65]">
            <div className="mb-2 flex items-center justify-between border-b border-hairline pb-2">
              <span className="eyebrow text-ink-muted">RUNTIME VERIFICATION</span>
              <span className="text-[11px] text-ink-subtle">v0.1.0</span>
            </div>
            <div className="space-y-1 text-ink">
              <p>
                <span className="mr-2 text-ink-muted">$</span>
                docker compose up -d
              </p>
              <p className="text-terminal-green">
                <span className="mr-2">✓</span>
                sqlite metadata mounted at /data/opentrove.db
              </p>
              <p className="pt-1">
                <span className="mr-2 text-ink-muted">$</span>
                opentrove connect --ssl=require --mode=read-only
              </p>
              <p className="text-terminal-green">
                <span className="mr-2">✓</span>
                connection url encrypted (aes-256-gcm) · credentials kept server-side
              </p>
            </div>
          </Card>
        </section>

        {/* Auth Card */}
        <Card className="p-6">
          <p className="eyebrow text-ink-muted">
            {needsSetup ? "FIRST-RUN SETUP" : "ADMIN AUTHENTICATION"}
          </p>
          <h2 className="mt-2 text-[26px] font-[450] leading-[1.15] tracking-[-0.04em] text-ink">
            {needsSetup ? "Create admin account" : "Sign in to OpenTrove"}
          </h2>
          <p className="mt-2 text-[14px] leading-[1.45] text-ink-secondary">
            {needsSetup
              ? "Configure the single administrator account stored in your local SQLite volume."
              : "Enter your administrator credentials to access your saved PostgreSQL connections."}
          </p>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
            {needsSetup && (
              <div className="space-y-1.5">
                <Label htmlFor="auth-name">Name</Label>
                <Input
                  id="auth-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Alex Morgan"
                  autoComplete="name"
                  required
                />
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="auth-email">Email</Label>
              <Input
                id="auth-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@localhost.local"
                autoComplete="email"
                spellCheck={false}
                required
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="auth-password">Password</Label>
                {needsSetup && (
                  <span className="font-mono text-[11px] text-ink-muted">MIN 8 CHARS</span>
                )}
              </div>
              <div className="relative">
                <Input
                  id="auth-password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={needsSetup ? "Create a strong password" : "Enter your password"}
                  autoComplete={needsSetup ? "new-password" : "current-password"}
                  minLength={needsSetup ? 8 : 1}
                  className="pr-10"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-1 top-0.5 flex size-8 items-center justify-center rounded-[4px] text-ink-muted transition-colors hover:text-ink"
                >
                  {showPassword ? (
                    <EyeOff className="size-4" strokeWidth={1.6} aria-hidden="true" />
                  ) : (
                    <Eye className="size-4" strokeWidth={1.6} aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-[6px] border border-danger/30 bg-danger-bg px-3 py-2 font-mono text-[12px] text-danger"
              >
                {error}
              </div>
            )}

            <Button type="submit" variant="primary" className="w-full justify-between" disabled={pending}>
              <span>
                {pending
                  ? needsSetup
                    ? "Creating account…"
                    : "Signing in…"
                  : needsSetup
                    ? "Complete setup"
                    : "Continue"}
              </span>
              <ArrowRight className="size-4" strokeWidth={1.6} aria-hidden="true" />
            </Button>
          </form>

          <p className="mt-5 border-t border-hairline pt-4 font-mono text-[11px] leading-[1.5] text-ink-muted">
            {needsSetup
              ? "› Setup locks permanently once the admin user is created."
              : "› Sessions use HTTP-only cookies scoped to this host."}
          </p>
        </Card>
      </main>

      <footer className="border-t border-hairline py-5">
        <div className="mx-auto flex max-w-[1280px] flex-col gap-2 px-5 font-mono text-[11px] text-ink-muted sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <span className="inline-flex items-center gap-1.5">
            <BrandMark className="size-3.5" />
            OPENTROVE v0.1.0
          </span>
          <span>POSTGRESQL MANAGEMENT FOR SELF-HOSTED INFRASTRUCTURE</span>
        </div>
      </footer>
    </div>
  )
}
