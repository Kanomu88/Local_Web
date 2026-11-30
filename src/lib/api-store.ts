import fs from "fs";
import path from "path";
import crypto from "crypto";

export interface ApiTokenRecord {
  id: string;
  name: string;
  token_hash: string;
  token_prefix: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

export interface ApiCallLog {
  id: string;
  token_id: string;
  token_name: string;
  timestamp: string;
  success: boolean;
  duration_ms: number;
  file_size_bytes: number;
  error_type: string | null;
  source_type: string;
}

interface ApiStoreData {
  tokens: ApiTokenRecord[];
  logs: ApiCallLog[];
}

const DATA_DIR = path.join(process.cwd(), ".data");
const STORE_FILE = path.join(DATA_DIR, "api-store.json");

// Rolling 60-second rate limiter in memory (per token)
const rateLimitMap = new Map<string, number[]>();
const RATE_LIMIT_PER_MINUTE = Number(process.env.API_RATE_LIMIT_PER_MINUTE || 30);
const MONTHLY_LIMIT = Number(process.env.API_MONTHLY_LIMIT || 10000);

function ensureStore(): ApiStoreData {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(STORE_FILE)) {
    const initial: ApiStoreData = { tokens: [], logs: [] };
    fs.writeFileSync(STORE_FILE, JSON.stringify(initial, null, 2), "utf-8");
    return initial;
  }
  try {
    return JSON.parse(fs.readFileSync(STORE_FILE, "utf-8")) as ApiStoreData;
  } catch {
    return { tokens: [], logs: [] };
  }
}

function saveStore(data: ApiStoreData) {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  // Keep latest 2000 logs to prevent unbounded file growth
  if (data.logs.length > 2000) {
    data.logs = data.logs.slice(-2000);
  }
  fs.writeFileSync(STORE_FILE, JSON.stringify(data, null, 2), "utf-8");
}

function hashToken(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

export function listApiTokens(): Omit<ApiTokenRecord, "token_hash">[] {
  const data = ensureStore();
  return data.tokens
    .slice()
    .reverse()
    .map(({ token_hash: _h, ...rest }) => rest);
}

export function createApiToken(name: string): {
  record: Omit<ApiTokenRecord, "token_hash">;
  token: string;
} {
  const cleanName = name.trim().slice(0, 100);
  if (!cleanName) throw new Error("Token name is required");

  const rawToken = `pdftion_${crypto.randomBytes(24).toString("hex")}`;
  const record: ApiTokenRecord = {
    id: crypto.randomUUID(),
    name: cleanName,
    token_hash: hashToken(rawToken),
    token_prefix: rawToken.slice(0, 15) + "...",
    created_at: new Date().toISOString(),
    last_used_at: null,
    revoked_at: null,
  };

  const data = ensureStore();
  data.tokens.push(record);
  saveStore(data);

  const { token_hash: _h, ...safe } = record;
  return { record: safe, token: rawToken };
}

export function revokeApiToken(id: string): boolean {
  const data = ensureStore();
  const target = data.tokens.find((t) => t.id === id);
  if (!target) return false;
  target.revoked_at = new Date().toISOString();
  saveStore(data);
  return true;
}

export function validateBearerToken(authHeader: string | null): {
  valid: boolean;
  tokenRecord?: ApiTokenRecord;
  rateLimited?: boolean;
  retryAfterSec?: number;
} {
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return { valid: false };
  }
  const raw = authHeader.slice(7).trim();
  if (!raw) return { valid: false };

  const hashed = hashToken(raw);
  const data = ensureStore();
  const found = data.tokens.find((t) => t.token_hash === hashed && !t.revoked_at);
  if (!found) return { valid: false };

  // Rolling 60s window rate limit
  const now = Date.now();
  const cutoff = now - 60_000;
  const timestamps = (rateLimitMap.get(found.id) || []).filter((ts) => ts > cutoff);
  if (timestamps.length >= RATE_LIMIT_PER_MINUTE) {
    const oldest = timestamps[0];
    const retryAfterSec = Math.max(1, Math.ceil((oldest + 60_000 - now) / 1000));
    return { valid: true, tokenRecord: found, rateLimited: true, retryAfterSec };
  }
  timestamps.push(now);
  rateLimitMap.set(found.id, timestamps);

  found.last_used_at = new Date().toISOString();
  saveStore(data);
  return { valid: true, tokenRecord: found };
}

export function recordApiCall(entry: Omit<ApiCallLog, "id" | "timestamp">) {
  const data = ensureStore();
  data.logs.push({
    ...entry,
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
  });
  saveStore(data);
}

export function getApiUsageStats() {
  const data = ensureStore();
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();

  const currentMonthLogs = data.logs.filter(
    (l) => new Date(l.timestamp).getTime() >= monthStart
  );
  const totalRequests = data.logs.length;
  const successful = data.logs.filter((l) => l.success).length;
  const failed = totalRequests - successful;
  const avgDuration =
    totalRequests > 0
      ? Math.round(data.logs.reduce((acc, l) => acc + l.duration_ms, 0) / totalRequests)
      : 0;
  const totalBytes = data.logs.reduce((acc, l) => acc + (l.file_size_bytes || 0), 0);

  return {
    current_month: {
      count: currentMonthLogs.length,
      limit: MONTHLY_LIMIT,
      percentage: MONTHLY_LIMIT > 0 ? (currentMonthLogs.length / MONTHLY_LIMIT) * 100 : 0,
    },
    rate_limit_per_minute: RATE_LIMIT_PER_MINUTE,
    total_requests: totalRequests,
    successful_requests: successful,
    failed_requests: failed,
    average_duration_ms: avgDuration,
    total_data_transferred_bytes: totalBytes,
  };
}

export function getDailyUsage(days = 30) {
  const data = ensureStore();
  const buckets = new Map<string, { date: string; success_count: number; failure_count: number }>();

  const today = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    const key = d.toISOString().slice(0, 10);
    buckets.set(key, { date: key, success_count: 0, failure_count: 0 });
  }

  for (const log of data.logs) {
    const key = log.timestamp.slice(0, 10);
    const bucket = buckets.get(key);
    if (bucket) {
      if (log.success) bucket.success_count++;
      else bucket.failure_count++;
    }
  }

  return Array.from(buckets.values());
}

export function getRecentApiCalls(limit = 20): ApiCallLog[] {
  const data = ensureStore();
  return data.logs.slice(-limit).reverse();
}
