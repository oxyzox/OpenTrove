import { Router } from "express"
import { z } from "zod"
import { encryptSecret } from "../crypto.js"
import {
  deleteConnectionRecord,
  insertConnection,
  listConnections,
  recordStorageSnapshot,
  updateConnection,
} from "../db.js"
import {
  evictPool,
  parsePostgresUrl,
  testPostgresConnection,
  testSavedConnection,
  withPgClient,
} from "../pg-manager.js"

export const connectionsRouter = Router()

const sslModeSchema = z.enum(["disable", "require", "verify-full"])

const testSchema = z.object({
  url: z.string().trim().min(1, "PostgreSQL URL is required"),
  sslMode: sslModeSchema.optional(),
})

const createSchema = z.object({
  name: z.string().trim().min(1, "Connection name is required").max(80),
  url: z.string().trim().min(1, "PostgreSQL URL is required"),
  sslMode: sslModeSchema.optional(),
  readOnly: z.boolean().default(true),
})

const patchSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  url: z.string().trim().min(1).optional(),
  sslMode: sslModeSchema.optional(),
  readOnly: z.boolean().optional(),
})

connectionsRouter.get("/", (_req, res) => {
  res.json({ connections: listConnections() })
})

connectionsRouter.post("/test", async (req, res) => {
  const parsed = testSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid input." })
    return
  }

  try {
    const info = parsePostgresUrl(parsed.data.url)
    const sslMode = parsed.data.sslMode ?? info.inferredSslMode
    const result = await testPostgresConnection(parsed.data.url, sslMode)
    res.json({ ok: true, ...result, sslMode })
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not connect to PostgreSQL."
    res.status(400).json({ ok: false, error: message })
  }
})

connectionsRouter.post("/", async (req, res) => {
  const parsed = createSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid input." })
    return
  }

  try {
    const info = parsePostgresUrl(parsed.data.url)
    const sslMode = parsed.data.sslMode ?? info.inferredSslMode
    const created = insertConnection({
      name: parsed.data.name,
      encryptedUrl: encryptSecret(parsed.data.url),
      host: info.host,
      port: info.port,
      database: info.database,
      username: info.username,
      sslMode,
      readOnly: parsed.data.readOnly,
    })

    // Best-effort initial size sample for trend chart
    void withPgClient(created.id, { enforceReadOnlyTx: true }, async (client) => {
      const r = await client.query<{ bytes: string }>(
        "SELECT pg_database_size(current_database())::bigint AS bytes",
      )
      const bytes = Number(r.rows[0]?.bytes ?? 0)
      if (bytes > 0) recordStorageSnapshot(created.id, bytes, 0)
    }).catch(() => {})

    res.status(201).json({ connection: created })
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to save connection."
    res.status(400).json({ error: message })
  }
})

connectionsRouter.patch("/:id", async (req, res) => {
  const id = String(req.params.id)
  const parsed = patchSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid input." })
    return
  }

  try {
    const patch: Parameters<typeof updateConnection>[1] = {
      name: parsed.data.name,
      sslMode: parsed.data.sslMode,
      readOnly: parsed.data.readOnly,
    }

    if (parsed.data.url) {
      const info = parsePostgresUrl(parsed.data.url)
      patch.encryptedUrl = encryptSecret(parsed.data.url)
      patch.host = info.host
      patch.port = info.port
      patch.database = info.database
      patch.username = info.username
      if (!parsed.data.sslMode) {
        patch.sslMode = info.inferredSslMode
      }
    }

    const updated = updateConnection(id, patch)
    if (!updated) {
      res.status(404).json({ error: "Connection not found." })
      return
    }

    await evictPool(id)
    res.json({ connection: updated })
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to update connection."
    res.status(400).json({ error: message })
  }
})

connectionsRouter.post("/:id/test", async (req, res) => {
  const id = String(req.params.id)
  try {
    const result = await testSavedConnection(id)
    res.json({ ok: true, ...result })
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not connect to PostgreSQL."
    res.status(400).json({ ok: false, error: message })
  }
})

connectionsRouter.delete("/:id", async (req, res) => {
  const id = String(req.params.id)
  await evictPool(id)
  const removed = deleteConnectionRecord(id)
  if (!removed) {
    res.status(404).json({ error: "Connection not found." })
    return
  }
  res.json({ ok: true })
})
