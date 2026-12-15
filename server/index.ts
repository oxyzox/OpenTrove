import fs from "node:fs"
import path from "node:path"
import cookieParser from "cookie-parser"
import express from "express"
import { listConnections, recordStorageSnapshot } from "./db.js"
import { requireAuth } from "./middleware/auth.js"
import { closeAllPools, withPgClient } from "./pg-manager.js"
import { authRouter } from "./routes/auth.js"
import { connectionsRouter } from "./routes/connections.js"
import { databaseRouter } from "./routes/database.js"
import { settingsRouter } from "./routes/settings.js"

const app = express()
const port = Number(process.env.PORT) || 4000
const isProd = process.env.NODE_ENV === "production"

// Support reverse proxies (Caddy, Nginx, Cloudflare Tunnel) for custom domains
app.set("trust proxy", 1)

// Security headers
app.disable("x-powered-by")
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff")
  res.setHeader("X-Frame-Options", "DENY")
  res.setHeader("Referrer-Policy", "same-origin")
  next()
})

app.use(cookieParser())
app.use(express.json({ limit: "2mb" }))

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "opentrove", version: "0.1.0" })
})

app.use("/api/auth", authRouter)
app.use("/api/settings", requireAuth, settingsRouter)
app.use("/api/connections", requireAuth, connectionsRouter)
app.use("/api/connections/:id", requireAuth, databaseRouter)

// Serve built Vite client in production
const clientDist = path.resolve(import.meta.dirname, "../client")
if (isProd && fs.existsSync(clientDist)) {
  app.use(express.static(clientDist))
  app.get("/{*splat}", (_req, res) => {
    res.sendFile(path.join(clientDist, "index.html"))
  })
}

// Hourly background storage sampler for saved connections
const SNAPSHOT_INTERVAL_MS = 60 * 60 * 1000
const snapshotTimer = setInterval(async () => {
  const connections = listConnections()
  for (const conn of connections) {
    try {
      await withPgClient(conn.id, { enforceReadOnlyTx: true }, async (client) => {
        const r = await client.query<{ bytes: string }>(
          "SELECT pg_database_size(current_database())::bigint AS bytes",
        )
        const bytes = Number(r.rows[0]?.bytes ?? 0)
        if (bytes > 0) recordStorageSnapshot(conn.id, bytes, 45 * 60 * 1000)
      })
    } catch {
      // Skip unreachable DBs silently during background polling
    }
  }
}, SNAPSHOT_INTERVAL_MS)
snapshotTimer.unref()

const server = app.listen(port, "0.0.0.0", () => {
  console.log(`⬡ OpenTrove API listening on http://127.0.0.1:${port}`)
})

async function shutdown() {
  clearInterval(snapshotTimer)
  await closeAllPools()
  server.close(() => process.exit(0))
}

process.on("SIGINT", () => void shutdown())
process.on("SIGTERM", () => void shutdown())
