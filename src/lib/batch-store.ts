import fs from "fs";
import path from "path";
import crypto from "crypto";

const BATCH_DIR = path.join(process.cwd(), ".data", "batches");
const TTL_MS = 30 * 60 * 1000; // 30 minutes
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function ensureDir() {
  if (!fs.existsSync(BATCH_DIR)) {
    fs.mkdirSync(BATCH_DIR, { recursive: true });
  }
}

export function isValidBatchId(id: string): boolean {
  return UUID_REGEX.test(id);
}

export function cleanupExpiredBatches() {
  ensureDir();
  const now = Date.now();
  try {
    for (const file of fs.readdirSync(BATCH_DIR)) {
      const fp = path.join(BATCH_DIR, file);
      const st = fs.statSync(fp);
      if (now - st.mtimeMs > TTL_MS) {
        fs.unlinkSync(fp);
      }
    }
  } catch {
    // ignore cleanup errors
  }
}

export function saveBatchArtifact(
  kind: "zip" | "pdf",
  bytes: Uint8Array | Buffer
): string {
  ensureDir();
  cleanupExpiredBatches();
  const id = crypto.randomUUID();
  const ext = kind === "zip" ? "zip" : "pdf";
  const fp = path.join(BATCH_DIR, `${id}.${ext}`);
  fs.writeFileSync(fp, bytes);
  return id;
}

export function readBatchArtifact(
  kind: "zip" | "pdf",
  id: string
): Buffer | null {
  if (!isValidBatchId(id)) return null;
  const ext = kind === "zip" ? "zip" : "pdf";
  const fp = path.join(BATCH_DIR, `${id}.${ext}`);
  if (!fs.existsSync(fp)) return null;
  return fs.readFileSync(fp);
}
