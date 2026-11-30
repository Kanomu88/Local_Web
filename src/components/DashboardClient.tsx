"use client";

import { useState, useEffect, useCallback } from "react";
import {
  Plus,
  Copy,
  Check,
  Trash2,
  CheckCircle2,
  XCircle,
  KeyRound,
  Bookmark,
} from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  Bar,
} from "recharts";
import { SavedPreset } from "@/lib/pdf-config";
import { formatBytes, formatDuration, formatRelativeTime } from "@/lib/utils";

const PRESETS_KEY = "pdftion_local_presets_v1";

interface TokenItem {
  id: string;
  name: string;
  token_prefix: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

interface UsageStats {
  current_month: { count: number; limit: number; percentage: number };
  rate_limit_per_minute: number;
  total_requests: number;
  successful_requests: number;
  failed_requests: number;
  average_duration_ms: number;
  total_data_transferred_bytes: number;
}

interface DailyUsage {
  date: string;
  dateLabel?: string;
  success_count: number;
  failure_count: number;
}

interface LogEntry {
  id: string;
  token_name: string;
  timestamp: string;
  success: boolean;
  duration_ms: number;
  file_size_bytes: number;
  error_type: string | null;
  source_type: string;
}

export function DashboardClient() {
  const [tab, setTab] = useState<"api" | "presets">("api");
  const [stats, setStats] = useState<UsageStats | null>(null);
  const [daily, setDaily] = useState<DailyUsage[]>([]);
  const [days, setDays] = useState<7 | 30>(30);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [tokens, setTokens] = useState<TokenItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [newTokenName, setNewTokenName] = useState("");
  const [creating, setCreating] = useState(false);
  const [revealedToken, setRevealedToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [presets, setPresets] = useState<SavedPreset[]>([]);
  const [origin, setOrigin] = useState("http://localhost:3000");

  useEffect(() => {
    setOrigin(window.location.origin);
    try {
      const saved = localStorage.getItem(PRESETS_KEY);
      if (saved) setPresets(JSON.parse(saved) as SavedPreset[]);
    } catch {
      // ignore
    }
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [uRes, tRes] = await Promise.all([
        fetch(`/api/usage?days=${days}&limit=20`),
        fetch("/api/tokens"),
      ]);
      const uData = await uRes.json();
      const tData = await tRes.json();

      if (uData.success) {
        setStats(uData.stats);
        setDaily(
          (uData.usage || []).map((d: DailyUsage) => ({
            ...d,
            dateLabel: new Date(d.date + "T00:00:00").toLocaleDateString("en-US", {
              month: "short",
              day: "numeric",
            }),
          }))
        );
        setLogs(uData.logs || []);
      }
      if (tData.success) {
        setTokens((tData.tokens || []).filter((t: TokenItem) => !t.revoked_at));
      }
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCreateToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTokenName.trim()) return;
    setCreating(true);
    try {
      const res = await fetch("/api/tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newTokenName.trim() }),
      });
      const data = await res.json();
      if (data.success && data.token?.token) {
        setRevealedToken(data.token.token);
        setNewTokenName("");
        await loadAll();
      }
    } finally {
      setCreating(false);
    }
  };

  const handleRevokeToken = async (id: string, name: string) => {
    if (!window.confirm(`Permanently revoke API token "${name}"?`)) return;
    await fetch(`/api/tokens/${id}`, { method: "DELETE" });
    await loadAll();
  };

  const handleDeletePreset = (id: string) => {
    const next = presets.filter((p) => p.id !== id);
    setPresets(next);
    try {
      localStorage.setItem(PRESETS_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const handleCopyToken = () => {
    if (!revealedToken) return;
    navigator.clipboard.writeText(revealedToken);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="container mx-auto max-w-5xl py-10 px-4 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold font-mono">Local Dashboard</h1>
          <p className="text-sm text-gray-600 mt-1">
            Manage your local REST API tokens, inspect usage analytics, and manage PDF presets.
          </p>
        </div>
        <div className="inline-flex border-4 border-black bg-white shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]">
          <button
            type="button"
            onClick={() => setTab("api")}
            className={`px-4 py-2 font-mono text-sm font-bold inline-flex items-center gap-2 ${
              tab === "api" ? "bg-blue-100 text-blue-900" : "bg-white text-gray-600"
            }`}
          >
            <KeyRound className="w-4 h-4" /> API Access
          </button>
          <button
            type="button"
            onClick={() => setTab("presets")}
            className={`px-4 py-2 font-mono text-sm font-bold inline-flex items-center gap-2 border-l-4 border-black ${
              tab === "presets" ? "bg-yellow-100 text-yellow-900" : "bg-white text-gray-600"
            }`}
          >
            <Bookmark className="w-4 h-4" /> Saved Presets ({presets.length})
          </button>
        </div>
      </div>

      {tab === "api" ? (
        <div className="space-y-6">
          {/* Usage Overview */}
          <div className="border-4 border-black bg-white shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] p-6 space-y-6">
            <div>
              <h2 className="text-xl font-bold font-mono">API Usage Overview</h2>
              <p className="text-sm text-gray-500">
                Real-time local usage metrics stored in <code>.data/api-store.json</code>
              </p>
            </div>

            {loading && !stats ? (
              <p className="text-sm text-gray-500">Loading stats...</p>
            ) : stats ? (
              <>
                <div className="space-y-2">
                  <div className="flex justify-between items-baseline">
                    <span className="text-sm font-medium">Current Month</span>
                    <div className="text-right">
                      <span className="text-2xl font-bold font-mono">
                        {stats.current_month.count}
                      </span>{" "}
                      <span className="text-sm text-gray-500">
                        of {stats.current_month.limit.toLocaleString()} requests
                      </span>
                    </div>
                  </div>
                  <div className="w-full h-3 bg-gray-200 border-2 border-black overflow-hidden">
                    <div
                      className="h-full bg-blue-600 transition-all"
                      style={{ width: `${Math.min(stats.current_month.percentage, 100)}%` }}
                    />
                  </div>
                  <p className="text-xs text-gray-500 text-right font-mono">
                    {stats.current_month.percentage.toFixed(1)}% used · Resets on the 1st of next
                    month
                  </p>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-5 gap-4 pt-4 border-t border-gray-200">
                  <div>
                    <p className="text-xs text-gray-500 uppercase font-mono">Total</p>
                    <p className="text-2xl font-bold font-mono">{stats.total_requests}</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 uppercase font-mono">Successful</p>
                    <p className="text-2xl font-bold font-mono text-green-600">
                      {stats.successful_requests}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 uppercase font-mono">Failed</p>
                    <p className="text-2xl font-bold font-mono text-red-600">
                      {stats.failed_requests}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 uppercase font-mono">Avg Duration</p>
                    <p className="text-2xl font-bold font-mono">
                      {formatDuration(stats.average_duration_ms)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 uppercase font-mono">Data Sent</p>
                    <p className="text-2xl font-bold font-mono">
                      {formatBytes(stats.total_data_transferred_bytes)}
                    </p>
                  </div>
                </div>
              </>
            ) : null}
          </div>

          {/* Usage Chart */}
          <div className="border-4 border-black bg-white shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] p-6 space-y-4">
            <div className="flex justify-between items-center">
              <h2 className="text-lg font-bold font-mono">API Usage Over Time</h2>
              <div className="flex gap-2">
                {([7, 30] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setDays(d)}
                    className={`px-3 py-1 text-xs font-mono font-bold border-2 border-black ${
                      days === d ? "bg-black text-white" : "bg-white text-gray-700 hover:bg-gray-100"
                    }`}
                  >
                    {d} days
                  </button>
                ))}
              </div>
            </div>
            <div className="w-full h-[260px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={daily}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="dateLabel" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="success_count" stackId="a" fill="#22c55e" name="Successful" />
                  <Bar dataKey="failure_count" stackId="a" fill="#ef4444" name="Failed" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Token Manager */}
          <div className="border-4 border-black bg-white shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] p-6 space-y-5">
            <div>
              <h2 className="text-lg font-bold font-mono">API Tokens</h2>
              <p className="text-sm text-gray-500">
                Create bearer tokens for automating PDF generation from scripts, n8n, Zapier, or Make.
              </p>
            </div>

            <form onSubmit={handleCreateToken} className="flex flex-col sm:flex-row gap-3">
              <input
                type="text"
                value={newTokenName}
                onChange={(e) => setNewTokenName(e.target.value)}
                placeholder="Token name (e.g., Personal Script, n8n)"
                maxLength={100}
                className="flex-1 px-3 py-2 border-2 border-black font-mono text-sm shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] focus:outline-none"
              />
              <button
                type="submit"
                disabled={creating || !newTokenName.trim()}
                className="inline-flex items-center justify-center px-4 py-2 bg-black text-white font-mono font-bold text-sm border-2 border-black shadow-[3px_3px_0px_0px_rgba(37,99,235,1)] hover:bg-gray-800 disabled:opacity-50"
              >
                <Plus className="w-4 h-4 mr-1.5" /> {creating ? "Creating..." : "Create Token"}
              </button>
            </form>

            {revealedToken && (
              <div className="p-4 bg-amber-50 border-2 border-amber-600 rounded space-y-2">
                <p className="text-sm font-bold text-amber-900">
                  Token Created! Copy it now — you won&apos;t be able to view it again:
                </p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    readOnly
                    value={revealedToken}
                    className="flex-1 px-3 py-1.5 bg-white border-2 border-black font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleCopyToken}
                    className="px-3 py-1.5 bg-white border-2 border-black font-mono text-xs font-bold inline-flex items-center gap-1 hover:bg-gray-100"
                  >
                    {copied ? <Check className="w-4 h-4 text-green-600" /> : <Copy className="w-4 h-4" />}
                    {copied ? "Copied" : "Copy"}
                  </button>
                </div>
              </div>
            )}

            {tokens.length === 0 ? (
              <p className="text-center py-6 text-sm text-gray-500">
                No active API tokens yet. Create one above to get started.
              </p>
            ) : (
              <div className="overflow-x-auto border-2 border-black">
                <table className="w-full text-sm">
                  <thead className="bg-gray-100 border-b-2 border-black font-mono text-xs uppercase">
                    <tr>
                      <th className="p-3 text-left">Name</th>
                      <th className="p-3 text-left">Prefix</th>
                      <th className="p-3 text-left">Created</th>
                      <th className="p-3 text-left">Last Used</th>
                      <th className="p-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200">
                    {tokens.map((tok) => (
                      <tr key={tok.id} className="hover:bg-gray-50">
                        <td className="p-3 font-semibold">{tok.name}</td>
                        <td className="p-3 font-mono text-xs text-gray-600">{tok.token_prefix}</td>
                        <td className="p-3 text-xs text-gray-600">
                          {new Date(tok.created_at).toLocaleString()}
                        </td>
                        <td className="p-3 text-xs text-gray-600">
                          {tok.last_used_at ? formatRelativeTime(tok.last_used_at) : "Never"}
                        </td>
                        <td className="p-3 text-right">
                          <button
                            type="button"
                            onClick={() => handleRevokeToken(tok.id, tok.name)}
                            className="p-1.5 text-red-600 hover:bg-red-50 rounded"
                            title="Revoke Token"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Recent API Logs */}
          <div className="border-4 border-black bg-white shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] p-6 space-y-4">
            <div>
              <h2 className="text-lg font-bold font-mono">Recent API Calls</h2>
              <p className="text-sm text-gray-500">Last 20 requests to /api/v1/notion/generate</p>
            </div>
            {logs.length === 0 ? (
              <p className="text-center py-6 text-sm text-gray-500">No API calls recorded yet.</p>
            ) : (
              <div className="overflow-x-auto border-2 border-black">
                <table className="w-full text-sm">
                  <thead className="bg-gray-100 border-b-2 border-black font-mono text-xs uppercase">
                    <tr>
                      <th className="p-3 text-left">Status</th>
                      <th className="p-3 text-left">Token</th>
                      <th className="p-3 text-left">Type</th>
                      <th className="p-3 text-left">Time</th>
                      <th className="p-3 text-left">Duration</th>
                      <th className="p-3 text-left">Size</th>
                      <th className="p-3 text-left">Error</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200">
                    {logs.map((l) => (
                      <tr key={l.id} className="hover:bg-gray-50">
                        <td className="p-3">
                          {l.success ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-bold rounded-full border border-green-600 text-green-700 bg-green-50">
                              <CheckCircle2 className="w-3 h-3" /> Success
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-bold rounded-full border border-red-600 text-red-700 bg-red-50">
                              <XCircle className="w-3 h-3" /> Failed
                            </span>
                          )}
                        </td>
                        <td className="p-3 font-mono text-xs">{l.token_name}</td>
                        <td className="p-3 font-mono text-xs uppercase">{l.source_type}</td>
                        <td className="p-3 text-xs text-gray-600">
                          {formatRelativeTime(l.timestamp)}
                        </td>
                        <td className="p-3 font-mono text-xs">{formatDuration(l.duration_ms)}</td>
                        <td className="p-3 font-mono text-xs">{formatBytes(l.file_size_bytes)}</td>
                        <td className="p-3 text-xs text-red-600">{l.error_type || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* API Docs */}
          <div className="border-4 border-black bg-white shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] p-6 space-y-4">
            <h2 className="text-lg font-bold font-mono">API Quick Reference</h2>
            <div className="space-y-3 text-sm">
              <div>
                <h4 className="font-semibold mb-1">Endpoint</h4>
                <code className="block bg-gray-100 border border-gray-300 p-2.5 rounded font-mono text-xs">
                  POST {origin}/api/v1/notion/generate
                </code>
              </div>
              <div>
                <h4 className="font-semibold mb-1">Authentication</h4>
                <code className="block bg-gray-100 border border-gray-300 p-2.5 rounded font-mono text-xs">
                  Authorization: Bearer pdftion_your_token_here
                </code>
              </div>
              <div>
                <h4 className="font-semibold mb-1">Example cURL (Notion or Markdown)</h4>
                <pre className="bg-gray-900 text-gray-100 p-3.5 rounded font-mono text-xs overflow-x-auto">{`curl -X POST "${origin}/api/v1/notion/generate" \\
  -H "Authorization: Bearer pdftion_your_token_here" \\
  -H "Content-Type: application/json" \\
  -d '{
    "url": "https://yourspace.notion.site/Page-Title-...",
    "config": {
      "theme": "light",
      "themeVariant": "paper",
      "fontSize": 12,
      "pageSize": "a4",
      "splitByHeading": false
    }
  }' --output document.pdf`}</pre>
              </div>
              <p className="text-xs text-gray-500">
                Also supports <code>{`{ "type": "markdown", "content": "# Hello", "config": {...} }`}</code>{" "}
                and <code>{`{ "type": "text", "content": "...", "config": {...} }`}</code>.
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="border-4 border-black bg-white shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] p-6 space-y-4">
          <h2 className="text-xl font-bold font-mono">Saved PDF Presets</h2>
          <p className="text-sm text-gray-600">
            Save presets anytime from the Preview or Batch sidebar. They are stored locally in your
            browser.
          </p>
          {presets.length === 0 ? (
            <p className="py-8 text-center text-sm text-gray-500">
              No presets saved yet. Open any document in Preview and click &quot;Save&quot; in the
              Presets section of the sidebar.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {presets.map((p) => (
                <div
                  key={p.id}
                  className="p-4 border-2 border-black shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] bg-gray-50 flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="flex justify-between items-start">
                      <h3 className="font-bold font-mono">{p.name}</h3>
                      <button
                        type="button"
                        onClick={() => handleDeletePreset(p.id)}
                        className="text-red-600 hover:bg-red-50 p-1 rounded"
                        title="Delete preset"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <p className="text-xs text-gray-500 mt-1">
                      Theme: {p.config.theme}/{p.config.themeVariant} · Font: {p.config.fontFamily}{" "}
                      ({p.config.fontSize}px) · {p.config.pageSize.toUpperCase()}{" "}
                      {p.config.orientation}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
