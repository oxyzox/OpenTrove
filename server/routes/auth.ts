import { Router } from "express"
import { z } from "zod"
import {
  generateToken,
  hashPassword,
  sha256Hex,
  verifyPassword,
} from "../crypto.js"
import {
  countAdminUsers,
  createAdminUser,
  createSession,
  deleteSession,
  findAdminByEmail,
} from "../db.js"
import {
  cookieOptions,
  readSessionUser,
  SESSION_COOKIE_NAME,
} from "../middleware/auth.js"

export const authRouter = Router()

const setupSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  email: z.string().trim().email("Enter a valid email address").max(160),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(128),
})

const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address"),
  password: z.string().min(1, "Password is required"),
})

authRouter.get("/status", (req, res) => {
  const needsSetup = countAdminUsers() === 0
  const user = needsSetup ? null : readSessionUser(req)
  res.json({ needsSetup, user })
})

authRouter.post("/setup", (req, res) => {
  if (countAdminUsers() > 0) {
    res.status(403).json({ error: "Admin account has already been configured." })
    return
  }

  const parsed = setupSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid input." })
    return
  }

  const user = createAdminUser({
    name: parsed.data.name,
    email: parsed.data.email,
    passwordHash: hashPassword(parsed.data.password),
  })

  const token = generateToken()
  createSession(sha256Hex(token), user.id)
  res.cookie(SESSION_COOKIE_NAME, token, cookieOptions())
  res.status(201).json({ user })
})

authRouter.post("/login", (req, res) => {
  if (countAdminUsers() === 0) {
    res.status(400).json({ error: "Initial setup has not been completed yet." })
    return
  }

  const parsed = loginSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid credentials." })
    return
  }

  const admin = findAdminByEmail(parsed.data.email)
  if (!admin || !verifyPassword(parsed.data.password, admin.password_hash)) {
    res.status(401).json({ error: "Invalid email or password." })
    return
  }

  const token = generateToken()
  createSession(sha256Hex(token), admin.id)
  res.cookie(SESSION_COOKIE_NAME, token, cookieOptions())
  res.json({
    user: {
      id: admin.id,
      name: admin.name,
      email: admin.email,
      createdAt: admin.created_at,
    },
  })
})

authRouter.post("/logout", (req, res) => {
  const rawToken = req.cookies?.[SESSION_COOKIE_NAME]
  if (typeof rawToken === "string" && rawToken.length >= 32) {
    deleteSession(sha256Hex(rawToken))
  }
  res.clearCookie(SESSION_COOKIE_NAME, { path: "/" })
  res.json({ ok: true })
})
