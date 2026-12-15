import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"

let cachedMasterKey: Buffer | null = null

export function getDataDir(): string {
  const dir = path.resolve(process.env.OPENTROVE_DATA_DIR || "./data")
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

function getMasterKey(): Buffer {
  if (cachedMasterKey) return cachedMasterKey

  const envHex = process.env.OPENTROVE_MASTER_KEY?.trim()
  if (envHex) {
    if (!/^[0-9a-fA-F]{64}$/.test(envHex)) {
      throw new Error(
        "OPENTROVE_MASTER_KEY must be a 64-character hex string (32 bytes).",
      )
    }
    cachedMasterKey = Buffer.from(envHex, "hex")
    return cachedMasterKey
  }

  const keyFile = path.join(getDataDir(), ".master-key")
  if (fs.existsSync(keyFile)) {
    const fileHex = fs.readFileSync(keyFile, "utf8").trim()
    if (/^[0-9a-fA-F]{64}$/.test(fileHex)) {
      cachedMasterKey = Buffer.from(fileHex, "hex")
      return cachedMasterKey
    }
  }

  const generated = crypto.randomBytes(32)
  fs.writeFileSync(keyFile, generated.toString("hex") + "\n", { mode: 0o600 })
  cachedMasterKey = generated
  return cachedMasterKey
}

/**
 * Encrypts a secret string using AES-256-GCM.
 * Format: ivHex:authTagHex:ciphertextHex
 */
export function encryptSecret(plaintext: string): string {
  const key = getMasterKey()
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv)
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()])
  const authTag = cipher.getAuthTag()
  return `${iv.toString("hex")}:${authTag.toString("hex")}:${encrypted.toString("hex")}`
}

export function decryptSecret(payload: string): string {
  const parts = payload.split(":")
  if (parts.length !== 3) {
    throw new Error("Invalid encrypted secret format.")
  }
  const [ivHex, tagHex, dataHex] = parts
  const key = getMasterKey()
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(ivHex, "hex"),
  )
  decipher.setAuthTag(Buffer.from(tagHex, "hex"))
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, "hex")),
    decipher.final(),
  ])
  return decrypted.toString("utf8")
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex")
  const derived = crypto.scryptSync(password, salt, 64).toString("hex")
  return `${salt}:${derived}`
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(":")
  if (!salt || !keyHex) return false
  const derived = crypto.scryptSync(password, salt, 64)
  const keyBuf = Buffer.from(keyHex, "hex")
  if (derived.length !== keyBuf.length) return false
  return crypto.timingSafeEqual(derived, keyBuf)
}

export function generateToken(): string {
  return crypto.randomBytes(32).toString("hex")
}

export function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex")
}
