import crypto from "crypto";
import fs from "fs";
import path from "path";

const ALGORITHM = "aes-256-gcm";
// The verification harness supplies an isolated synthetic-key path. Normal
// launches retain the existing data directory and encryption format.
const KEY_FILE = process.env.NTK_ENCRYPTION_KEY_PATH
  ? path.resolve(process.env.NTK_ENCRYPTION_KEY_PATH)
  : path.resolve(process.cwd(), "data", ".encryption-key");

function getEncryptionKey(): Buffer {
  const dataDir = path.dirname(KEY_FILE);
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  if (fs.existsSync(KEY_FILE)) {
    return Buffer.from(fs.readFileSync(KEY_FILE, "utf-8").trim(), "hex");
  }

  const key = crypto.randomBytes(32);
  fs.writeFileSync(KEY_FILE, key.toString("hex"), { mode: 0o600 });
  return key;
}

export function encryptApiKey(plaintext: string): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);

  let encrypted = cipher.update(plaintext, "utf-8", "hex");
  encrypted += cipher.final("hex");
  const authTag = cipher.getAuthTag();

  // Format: iv:authTag:encrypted
  return `${iv.toString("hex")}:${authTag.toString("hex")}:${encrypted}`;
}

export function decryptApiKey(encrypted: string): string {
  const key = getEncryptionKey();
  const [ivHex, authTagHex, encryptedData] = encrypted.split(":");

  const iv = Buffer.from(ivHex, "hex");
  const authTag = Buffer.from(authTagHex, "hex");
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);

  let decrypted = decipher.update(encryptedData, "hex", "utf-8");
  decrypted += decipher.final("utf-8");
  return decrypted;
}

export function maskApiKey(key: string): string {
  if (key.length <= 8) return "••••••••";
  const start = key.substring(0, 3);
  const end = key.substring(key.length - 4);
  const masked = "•".repeat(Math.min(key.length - 7, 20));
  return `${start}${masked}${end}`;
}
