import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function extractNotionPageId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  // Direct 32-char hex or UUID
  const directUuid = trimmed.replace(/-/g, "");
  if (/^[a-f0-9]{32}$/i.test(directUuid)) {
    return directUuid.toLowerCase();
  }

  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    // Accept notion.so, notion.site, or any custom domain containing a 32-char Notion ID
    if (!host.includes("notion.") && !parsed.pathname.match(/[a-f0-9]{32}/i)) {
      return null;
    }

    // Check query param `p=` (Notion peek view)
    const pParam = parsed.searchParams.get("p");
    if (pParam) {
      const cleanP = pParam.replace(/-/g, "");
      if (/^[a-f0-9]{32}$/i.test(cleanP)) return cleanP.toLowerCase();
    }

    // Check pathname segments
    const segments = parsed.pathname.split("/").filter(Boolean);
    for (let i = segments.length - 1; i >= 0; i--) {
      const seg = segments[i];
      const parts = seg.split("-");
      const last = parts[parts.length - 1];
      if (last && /^[a-f0-9]{32}$/i.test(last)) {
        return last.toLowerCase();
      }
      const noDash = seg.replace(/-/g, "");
      if (/^[a-f0-9]{32}$/i.test(noDash)) {
        return noDash.toLowerCase();
      }
      const match = seg.match(/([a-f0-9]{32})$/i);
      if (match) return match[1].toLowerCase();
    }
    return null;
  } catch {
    return null;
  }
}

export function toNotionUuid(pageId: string): string {
  const clean = pageId.replace(/-/g, "").toLowerCase();
  if (clean.length !== 32) return pageId;
  return `${clean.slice(0, 8)}-${clean.slice(8, 12)}-${clean.slice(12, 16)}-${clean.slice(16, 20)}-${clean.slice(20)}`;
}

export function getCookieClient(name: string): string | null {
  if (typeof document === "undefined") return null;
  const parts = `; ${document.cookie}`.split(`; ${name}=`);
  if (parts.length === 2) {
    const val = parts.pop()?.split(";").shift();
    return val ? decodeURIComponent(val) : null;
  }
  return null;
}

export function sanitizeFilename(name: string, fallback = "document"): string {
  const cleaned = name
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);
  return cleaned || fallback;
}

export function formatBytes(bytes: number): string {
  if (!bytes) return "—";
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)}KB`;
  if (bytes < 1073741824) return `${(bytes / 1048576).toFixed(1)}MB`;
  return `${(bytes / 1073741824).toFixed(1)}GB`;
}

export function formatDuration(ms: number): string {
  return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
}

export function formatRelativeTime(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  const diff = now.getTime() - date.getTime();
  const mins = Math.floor(diff / 60000);
  const hours = Math.floor(diff / 3600000);
  const days = Math.floor(diff / 86400000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  if (hours < 24) return `${hours}h ago`;
  if (days < 7) return `${days}d ago`;
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: date.getFullYear() !== now.getFullYear() ? "numeric" : undefined,
  });
}
