import dns from "node:dns/promises"
import { Router } from "express"
import { z } from "zod"
import { getDataDir, hashPassword, sha256Hex, verifyPassword } from "../crypto.js"
import {
  countUserSessions,
  deleteOtherSessions,
  findAdminByEmail,
  findAdminById,
  getAppSettings,
  listConnections,
  saveAppSettings,
  updateAdminPassword,
  updateAdminProfile,
} from "../db.js"
import { SESSION_COOKIE_NAME } from "../middleware/auth.js"

export const settingsRouter = Router()

const profileSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  email: z.string().trim().email("Enter a valid email address").max(160),
})

const passwordSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required"),
  newPassword: z
    .string()
    .min(8, "New password must be at least 8 characters")
    .max(128),
  revokeOtherSessions: z.boolean().optional(),
})

const domainSchema = z.object({
  customDomain: z
    .string()
    .trim()
    .max(253)
    .transform((v) =>
      v
        .replace(/^https?:\/\//i, "")
        .replace(/\/.*$/, "")
        .toLowerCase(),
    )
    .refine(
      (v) =>
        v === "" ||
        /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/.test(
          v,
        ),
      "Enter a valid domain name (e.g. db.example.com)",
    ),
  protocol: z.enum(["https", "http"]),
  secureCookies: z.boolean(),
  trustProxy: z.boolean(),
})

const preferencesSchema = z.object({
  statementTimeoutMs: z.number().int().min(1000).max(60_000),
  defaultReadOnly: z.boolean(),
})

settingsRouter.get("/", (req, res) => {
  const user = req.user!
  const settings = getAppSettings()
  const activeSessions = countUserSessions(user.id)

  res.json({
    settings,
    runtime: {
      port: Number(process.env.PORT) || 4000,
      dataDir: getDataDir(),
      masterKeySource: process.env.OPENTROVE_MASTER_KEY?.trim()
        ? "environment"
        : "data-volume",
      nodeVersion: process.version,
      connectionsCount: listConnections().length,
      activeSessions,
    },
  })
})

settingsRouter.patch("/profile", (req, res) => {
  const parsed = profileSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid profile." })
    return
  }

  const user = req.user!
  const existing = findAdminByEmail(parsed.data.email)
  if (existing && existing.id !== user.id) {
    res.status(409).json({ error: "That email address is already in use." })
    return
  }

  const updated = updateAdminProfile(user.id, parsed.data)
  res.json({ user: updated })
})

settingsRouter.post("/password", (req, res) => {
  const parsed = passwordSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid password." })
    return
  }

  const admin = findAdminById(req.user!.id)
  if (!admin) {
    res.status(404).json({ error: "Admin user not found." })
    return
  }

  if (!verifyPassword(parsed.data.currentPassword, admin.password_hash)) {
    res.status(401).json({ error: "Current password is incorrect." })
    return
  }

  updateAdminPassword(admin.id, hashPassword(parsed.data.newPassword))

  let revokedCount = 0
  if (parsed.data.revokeOtherSessions) {
    const rawToken = req.cookies?.[SESSION_COOKIE_NAME]
    if (typeof rawToken === "string" && rawToken.length >= 32) {
      revokedCount = deleteOtherSessions(admin.id, sha256Hex(rawToken))
    }
  }

  res.json({ ok: true, revokedCount })
})

settingsRouter.delete("/sessions/others", (req, res) => {
  const rawToken = req.cookies?.[SESSION_COOKIE_NAME]
  if (typeof rawToken !== "string" || rawToken.length < 32) {
    res.status(400).json({ error: "Active session token not found." })
    return
  }
  const revokedCount = deleteOtherSessions(req.user!.id, sha256Hex(rawToken))
  res.json({ ok: true, revokedCount, activeSessions: countUserSessions(req.user!.id) })
})

settingsRouter.patch("/domain", (req, res) => {
  const parsed = domainSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid domain config." })
    return
  }

  const settings = saveAppSettings(parsed.data)
  res.json({ settings })
})

settingsRouter.post("/domain/verify", async (req, res) => {
  const rawDomain =
    typeof req.body?.domain === "string" && req.body.domain.trim()
      ? req.body.domain.trim()
      : getAppSettings().customDomain

  const domain = rawDomain
    .replace(/^https?:\/\//i, "")
    .replace(/\/.*$/, "")
    .toLowerCase()

  if (!domain) {
    res.status(400).json({ error: "Enter a custom domain before verifying DNS." })
    return
  }

  const [aRes, aaaaRes, cnameRes] = await Promise.allSettled([
    dns.resolve4(domain),
    dns.resolve6(domain),
    dns.resolveCname(domain),
  ])

  const ipv4 = aRes.status === "fulfilled" ? aRes.value : []
  const ipv6 = aaaaRes.status === "fulfilled" ? aaaaRes.value : []
  const cname = cnameRes.status === "fulfilled" ? cnameRes.value : []
  const resolved = ipv4.length > 0 || ipv6.length > 0 || cname.length > 0

  res.json({
    domain,
    resolved,
    records: {
      a: ipv4,
      aaaa: ipv6,
      cname,
    },
    checkedAt: new Date().toISOString(),
  })
})

settingsRouter.patch("/preferences", (req, res) => {
  const parsed = preferencesSchema.safeParse(req.body)
  if (!parsed.success) {
    res
      .status(400)
      .json({ error: parsed.error.issues[0]?.message ?? "Invalid preferences." })
    return
  }

  const settings = saveAppSettings(parsed.data)
  res.json({ settings })
})
