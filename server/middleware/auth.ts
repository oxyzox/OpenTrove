import type { NextFunction, Request, Response } from "express"
import { sha256Hex } from "../crypto.js"
import { getAppSettings, getUserBySessionHash, type SafeUser } from "../db.js"

export const SESSION_COOKIE_NAME = "opentrove_session"

declare global {
  namespace Express {
    interface Request {
      user?: SafeUser
    }
  }
}

export function readSessionUser(req: Request): SafeUser | null {
  const rawToken = req.cookies?.[SESSION_COOKIE_NAME]
  if (typeof rawToken !== "string" || rawToken.length < 32) return null
  return getUserBySessionHash(sha256Hex(rawToken))
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const user = readSessionUser(req)
  if (!user) {
    res.status(401).json({ error: "Authentication required." })
    return
  }
  req.user = user
  next()
}

export function cookieOptions() {
  const secure =
    process.env.OPENTROVE_SECURE_COOKIES === "true" || getAppSettings().secureCookies
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure,
    path: "/",
    maxAge: 14 * 24 * 60 * 60 * 1000,
  }
}
