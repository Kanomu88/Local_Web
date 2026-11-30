"use client";

import { useState, useEffect, useRef } from "react";
import {
  Globe,
  ClipboardPaste,
  X,
  Download,
  Copy,
  Check,
  History,
  ArrowUpDown,
  Trash2,
  Loader2,
  Image as ImageIcon,
  Film,
  Music,
  Subtitles,
  Archive,
  Square,
  AlertCircle,
  RefreshCw,
  Search,
  Layers,
} from "lucide-react";
import type { SnapParseResult, SnapMediaFormat } from "@/lib/snapwc";
import { formatBytes, formatRelativeTime, getCookieClient } from "@/lib/utils";

const HISTORY_KEY = "snapwc_local_history_v1";

const PLATFORMS = [
  "TikTok",
  "Instagram",
  "X (Twitter)",
  "Facebook",
  "Reddit",
  "Pinterest",
  "Threads",
  "Bilibili",
  "Douyin",
  "Dailymotion",
  "SoundCloud",
  "Vimeo",
  "Twitch",
  "Xiaohongshu",
  "Suno",
  "1,700+ Sites",
];

interface HistoryEntry {
  url: string;
  title: string;
  platform: string;
  timestamp: number;
}

interface RowJob {
  jobId: string;
  status: "running" | "done" | "error" | "cancelled";
  progress: number;
  message: string;
  filename: string | null;
  fileSizeBytes: number | null;
  downloadUrl: string | null;
  error: string | null;
}

export function SnapWcClient() {
  const [inputText, setInputText] = useState("");
  const [parsing, setParsing] = useState(false);
  const [parseProgress, setParseProgress] = useState(0);
  const [parseError, setParseError] = useState<string | null>(null);
  const [result, setResult] = useState<SnapParseResult | null>(null);

  // History dropdown (up to 2000 items like SnapWC)
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historySort, setHistorySort] = useState<"desc" | "asc">("desc");
  const wrapRef = useRef<HTMLDivElement>(null);

  // Clipboard copy feedback
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [subQuery, setSubQuery] = useState("");
  const [zippingImages, setZippingImages] = useState(false);

  // Active download jobs per format row
  const [jobs, setJobs] = useState<Record<string, RowJob>>({});
  const esMapRef = useRef<Record<string, EventSource>>({});

  useEffect(() => {
    try {
      const saved = localStorage.getItem(HISTORY_KEY);
      if (saved) setHistory(JSON.parse(saved) as HistoryEntry[]);
    } catch {
      // ignore
    }
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setHistoryOpen(false);
      }
    };
    document.addEventListener("click", onDocClick);
    const esMap = esMapRef.current;
    return () => {
      document.removeEventListener("click", onDocClick);
      Object.values(esMap).forEach((es) => es.close());
    };
  }, []);

  const saveHistory = (next: HistoryEntry[]) => {
    setHistory(next);
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(next.slice(0, 2000)));
    } catch {
      // ignore
    }
  };

  const pushHistory = (url: string, title: string, platform: string) => {
    const filtered = history.filter((h) => h.url !== url);
    saveHistory([{ url, title, platform, timestamp: Date.now() }, ...filtered]);
  };

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1800);
    } catch {
      // ignore
    }
  };

  const ensureCsrf = async (): Promise<string> => {
    let csrf = getCookieClient("csrf-token");
    if (!csrf) {
      await fetch("/", { method: "HEAD" }).catch(() => {});
      csrf = getCookieClient("csrf-token");
    }
    return csrf || "";
  };

  const handleParse = async (overrideInput?: string) => {
    const raw = (overrideInput ?? inputText).trim();
    if (!raw) {
      setParseError("Please paste a link or share text containing a URL.");
      return;
    }

    Object.values(esMapRef.current).forEach((es) => es.close());
    esMapRef.current = {};
    setJobs({});
    setHistoryOpen(false);
    setParseError(null);
    setParsing(true);
    setParseProgress(12);
    setSubQuery("");

    const timer = setInterval(() => {
      setParseProgress((p) => (p < 88 ? p + (p < 40 ? 6 : 2) : p));
    }, 350);

    try {
      const csrf = await ensureCsrf();
      const res = await fetch("/api/snapwc/parse", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(csrf ? { "X-CSRF-Token": csrf } : {}),
        },
        body: JSON.stringify({ url: raw }),
      });

      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `Parse failed (${res.status})`);
      }

      const data = json.data as SnapParseResult;
      setParseProgress(100);
      setResult(data);
      pushHistory(data.sourceUrl, data.title, data.platform);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : "Failed to parse URL.");
    } finally {
      clearInterval(timer);
      setParsing(false);
    }
  };

  const handlePaste = async () => {
    try {
      const txt = await navigator.clipboard.readText();
      if (txt?.trim()) {
        setInputText(txt.trim());
        setParseError(null);
      }
    } catch {
      // ignore
    }
  };

  const triggerDownload = (url: string, filename?: string | null) => {
    const a = document.createElement("a");
    a.href = url;
    if (filename) a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const startFormatDownload = async (fmt: SnapMediaFormat) => {
    if (!result) return;
    setJobs((prev) => ({
      ...prev,
      [fmt.id]: {
        jobId: "",
        status: "running",
        progress: 2,
        message: "Starting...",
        filename: null,
        fileSizeBytes: null,
        downloadUrl: null,
        error: null,
      },
    }));

    try {
      const csrf = await ensureCsrf();
      const res = await fetch("/api/snapwc/job", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(csrf ? { "X-CSRF-Token": csrf } : {}),
        },
        body: JSON.stringify({
          url: result.sourceUrl,
          category: fmt.category,
          formatId: fmt.formatId,
          height: fmt.height || undefined,
          convertMp3: Boolean(fmt.needsConvertMp3),
          title: result.title,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Could not start download job");
      }

      const jobId = json.job.id as string;
      const es = new EventSource(`/api/snapwc/job/${jobId}/events`);
      esMapRef.current[fmt.id] = es;

      es.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data);
          setJobs((prev) => ({
            ...prev,
            [fmt.id]: {
              jobId,
              status: msg.status,
              progress: msg.progress ?? 0,
              message: msg.message || "",
              filename: msg.filename || null,
              fileSizeBytes: msg.fileSizeBytes ?? null,
              downloadUrl: msg.downloadUrl || null,
              error: msg.error || null,
            },
          }));
          if (msg.status === "done") {
            es.close();
            delete esMapRef.current[fmt.id];
            if (msg.downloadUrl) triggerDownload(msg.downloadUrl, msg.filename);
          } else if (msg.status === "error" || msg.status === "cancelled") {
            es.close();
            delete esMapRef.current[fmt.id];
          }
        } catch {
          // ignore
        }
      };

      es.onerror = () => {
        es.close();
        delete esMapRef.current[fmt.id];
      };
    } catch (err) {
      setJobs((prev) => ({
        ...prev,
        [fmt.id]: {
          jobId: "",
          status: "error",
          progress: 0,
          message: "",
          filename: null,
          fileSizeBytes: null,
          downloadUrl: null,
          error: err instanceof Error ? err.message : "Download failed",
        },
      }));
    }
  };

  const stopFormatJob = async (fmtId: string) => {
    const j = jobs[fmtId];
    if (esMapRef.current[fmtId]) {
      esMapRef.current[fmtId].close();
      delete esMapRef.current[fmtId];
    }
    if (j?.jobId) {
      await fetch(`/api/snapwc/job/${j.jobId}`, { method: "DELETE" }).catch(() => {});
    }
    setJobs((prev) => {
      const next = { ...prev };
      delete next[fmtId];
      return next;
    });
  };

  const handleDownloadImagesZip = async () => {
    if (!result || result.images.length === 0 || zippingImages) return;
    setZippingImages(true);
    try {
      const csrf = await ensureCsrf();
      const res = await fetch("/api/snapwc/images-zip", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(csrf ? { "X-CSRF-Token": csrf } : {}),
        },
        body: JSON.stringify({
          urls: result.images.map((i) => i.url),
          title: result.title,
        }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || "ZIP download failed");
      }
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      triggerDownload(blobUrl, `${result.platform.toLowerCase()}-images.zip`);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
    } catch (err) {
      alert(err instanceof Error ? err.message : "Failed to create ZIP");
    } finally {
      setZippingImages(false);
    }
  };

  const sortedHistory = [...history].sort((a, b) =>
    historySort === "desc" ? b.timestamp - a.timestamp : a.timestamp - b.timestamp
  );

  const filteredSubs = result
    ? result.subtitles.filter(
        (s) =>
          !subQuery.trim() ||
          s.name.toLowerCase().includes(subQuery.toLowerCase()) ||
          s.lang.toLowerCase().includes(subQuery.toLowerCase())
      )
    : [];

  const renderFormatColumn = (
    title: string,
    icon: React.ReactNode,
    badgeClass: string,
    items: SnapMediaFormat[]
  ) => {
    if (items.length === 0) return null;
    return (
      <div className="border-4 border-black bg-white shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] flex flex-col">
        <div className={`px-4 py-3 border-b-4 border-black flex items-center justify-between ${badgeClass}`}>
          <div className="flex items-center gap-2 font-mono font-bold text-sm">
            {icon}
            <span>{title}</span>
          </div>
          <span className="px-2 py-0.5 text-xs font-mono font-bold bg-black text-white rounded-full">
            {items.length}
          </span>
        </div>

        <ul className="divide-y-2 divide-gray-200 p-3 space-y-2 flex-1">
          {items.map((fmt) => {
            const j = jobs[fmt.id];
            const isRunning = j?.status === "running";
            const isDone = j?.status === "done";
            return (
              <li key={fmt.id} className="pt-2 first:pt-0 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-bold font-mono text-sm text-gray-900">{fmt.label}</span>
                      {fmt.isStream && (
                        <span className="px-1.5 py-0.5 text-[10px] font-mono font-bold bg-amber-100 border border-amber-500 text-amber-900 rounded">
                          HLS/DASH
                        </span>
                      )}
                    </div>
                    <p className="text-xs font-mono text-gray-500">
                      {[
                        fmt.ext,
                        fmt.resolution,
                        fmt.fps ? `${fmt.fps}fps` : null,
                        fmt.fileSizeBytes ? `~${formatBytes(fmt.fileSizeBytes)}` : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {fmt.directUrl && (
                      <button
                        type="button"
                        onClick={() => copyText(`link-${fmt.id}`, fmt.directUrl!)}
                        className="p-1.5 border-2 border-black bg-white hover:bg-gray-100 rounded"
                        title="Copy direct stream URL"
                      >
                        {copiedKey === `link-${fmt.id}` ? (
                          <Check className="w-3.5 h-3.5 text-green-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}

                    {isDone && j.downloadUrl ? (
                      <a
                        href={j.downloadUrl}
                        download={j.filename || undefined}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-mono font-bold bg-green-600 text-white border-2 border-black shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] rounded"
                      >
                        <Download className="w-3.5 h-3.5" /> Save
                      </a>
                    ) : isRunning ? (
                      <button
                        type="button"
                        onClick={() => stopFormatJob(fmt.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-mono font-bold bg-red-100 text-red-900 border-2 border-black rounded"
                      >
                        <Square className="w-3 h-3 fill-current" /> {j.progress}%
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => startFormatDownload(fmt)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-mono font-bold bg-teal-600 hover:bg-teal-700 text-white border-2 border-black shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] rounded"
                      >
                        <Download className="w-3.5 h-3.5" /> Download
                      </button>
                    )}
                  </div>
                </div>

                {isRunning && (
                  <div className="space-y-1">
                    <div className="w-full h-2 bg-gray-200 border border-black overflow-hidden">
                      <div
                        className="h-full bg-teal-600 transition-all duration-300"
                        style={{ width: `${j.progress}%` }}
                      />
                    </div>
                    <p className="text-[11px] font-mono text-gray-600">{j.message}</p>
                  </div>
                )}

                {j?.status === "error" && (
                  <p className="text-xs font-mono text-red-600 bg-red-50 p-1.5 border border-red-300 rounded">
                    {j.error}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    );
  };

  return (
    <div className="container mx-auto max-w-6xl py-10 px-4 sm:px-6 space-y-8">
      {/* Hero */}
      <div className="text-center space-y-3">
        <div className="inline-flex items-center gap-2 px-3 py-1 border-2 border-black bg-teal-100 text-teal-950 font-mono text-xs font-bold shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]">
          <Globe className="w-3.5 h-3.5 text-teal-700" />
          SnapWC Local — Universal Multi-Platform Media Parser
        </div>
        <h1 className="text-3xl sm:text-5xl font-black font-mono tracking-tight text-black">
          Universal Video, Image &amp; Subtitle Downloader
        </h1>
        <p className="text-sm sm:text-base text-gray-600 font-mono max-w-3xl mx-auto">
          Paste any link — or messy share text containing a link — from TikTok, X, Instagram,
          Facebook, Reddit, Pinterest, Bilibili, SoundCloud, Vimeo, or 1,700+ sites. Extract Muxed
          MP4, HD Video, Audio/MP3, Image Galleries (ZIP), Covers &amp; Subtitles locally.
        </p>

        {/* Platform Badges */}
        <div className="flex flex-wrap justify-center gap-1.5 pt-2 max-w-3xl mx-auto">
          {PLATFORMS.map((p) => (
            <span
              key={p}
              className="px-2.5 py-0.5 text-[11px] font-mono font-bold bg-white border-2 border-black shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]"
            >
              {p}
            </span>
          ))}
        </div>
      </div>

      {/* Input + Local History Card */}
      <div ref={wrapRef} className="relative max-w-3xl mx-auto">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleParse();
          }}
          className="border-4 border-black bg-white shadow-[6px_6px_0px_0px_rgba(0,0,0,1)] p-5 space-y-3"
        >
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1 flex items-center">
              <input
                type="text"
                value={inputText}
                onFocus={() => history.length > 0 && setHistoryOpen(true)}
                onChange={(e) => {
                  setInputText(e.target.value);
                  if (parseError) setParseError(null);
                }}
                placeholder="Paste video/image link or share text containing a URL..."
                className="w-full h-12 pl-3.5 pr-28 text-sm font-mono border-4 border-black shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] bg-white focus:outline-none"
              />
              <div className="absolute right-2 flex items-center gap-1">
                {history.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setHistoryOpen((o) => !o)}
                    className="p-1.5 text-gray-600 hover:text-black hover:bg-gray-100 rounded"
                    title={`Local History (${history.length})`}
                  >
                    <History className="w-4 h-4" />
                  </button>
                )}
                {inputText ? (
                  <button
                    type="button"
                    onClick={() => setInputText("")}
                    className="p-1.5 text-gray-500 hover:text-black rounded"
                    title="Clear"
                  >
                    <X className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handlePaste}
                    className="inline-flex items-center gap-1 px-2 py-1 text-xs font-mono font-bold border-2 border-black bg-gray-100 hover:bg-gray-200 rounded"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5" /> Paste
                  </button>
                )}
              </div>
            </div>

            <button
              type="submit"
              disabled={parsing || !inputText.trim()}
              className="h-12 px-5 border-4 border-black shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] bg-teal-600 hover:bg-teal-700 text-white font-mono font-bold uppercase text-sm inline-flex items-center justify-center gap-2 disabled:opacity-50 shrink-0"
            >
              {parsing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> {parseProgress}%
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" /> Get Links
                </>
              )}
            </button>
          </div>

          {parsing && (
            <div className="w-full h-2.5 bg-gray-200 border-2 border-black overflow-hidden">
              <div
                className="h-full bg-teal-600 transition-all duration-300"
                style={{ width: `${parseProgress}%` }}
              />
            </div>
          )}

          <p className="text-xs text-gray-500 font-mono">
            Tip: You can paste full share messages from TikTok, Douyin, Xiaohongshu, or X — the URL
            is extracted automatically.
          </p>
        </form>

        {/* Local History Dropdown (SnapWC feature!) */}
        {historyOpen && history.length > 0 && (
          <div className="absolute z-40 left-0 right-0 mt-2 border-4 border-black bg-white shadow-[6px_6px_0px_0px_rgba(0,0,0,1)]">
            <div className="px-4 py-2.5 bg-gray-100 border-b-2 border-black flex items-center justify-between">
              <span className="text-xs font-mono font-bold uppercase text-gray-700">
                Local History ({history.length})
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setHistorySort((s) => (s === "desc" ? "asc" : "desc"))}
                  className="inline-flex items-center gap-1 px-2 py-1 text-xs font-mono border border-black bg-white hover:bg-gray-50 rounded"
                >
                  <ArrowUpDown className="w-3 h-3" /> {historySort === "desc" ? "Newest" : "Oldest"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (window.confirm("Clear all local parse history?")) {
                      saveHistory([]);
                      setHistoryOpen(false);
                    }
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 text-xs font-mono border border-red-600 text-red-700 bg-white hover:bg-red-50 rounded"
                >
                  <Trash2 className="w-3 h-3" /> Clear All
                </button>
              </div>
            </div>
            <ul className="max-h-64 overflow-y-auto divide-y divide-gray-200">
              {sortedHistory.slice(0, 50).map((item) => (
                <li
                  key={item.url}
                  className="px-4 py-2.5 hover:bg-teal-50 flex items-center justify-between gap-3 cursor-pointer"
                  onClick={() => {
                    setInputText(item.url);
                    setHistoryOpen(false);
                    handleParse(item.url);
                  }}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="px-1.5 py-0.5 text-[10px] font-mono font-bold bg-gray-200 border border-black rounded">
                        {item.platform}
                      </span>
                      <span className="text-xs font-bold text-gray-900 truncate">{item.title}</span>
                    </div>
                    <p className="text-[11px] font-mono text-gray-500 truncate mt-0.5">
                      {item.url}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[10px] font-mono text-gray-400">
                      {formatRelativeTime(new Date(item.timestamp).toISOString())}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        saveHistory(history.filter((h) => h.url !== item.url));
                      }}
                      className="p-1 text-gray-400 hover:text-red-600"
                      title="Remove from history"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* Parse Error */}
      {parseError && !parsing && (
        <div className="max-w-3xl mx-auto border-4 border-black bg-red-50 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] p-5 flex items-start gap-3">
          <AlertCircle className="w-6 h-6 text-red-600 shrink-0 mt-0.5" />
          <div className="space-y-2">
            <h3 className="font-bold font-mono text-red-900">Could not extract media</h3>
            <p className="text-sm text-red-800">{parseError}</p>
            <button
              type="button"
              onClick={() => handleParse()}
              className="inline-flex items-center gap-1 px-3 py-1 text-xs font-mono font-bold border-2 border-black bg-white rounded"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Retry
            </button>
          </div>
        </div>
      )}

      {/* Results */}
      {result && !parsing && (
        <div className="space-y-6">
          {/* Header / Cover / Copy Title & Description */}
          <div className="border-4 border-black bg-white shadow-[6px_6px_0px_0px_rgba(0,0,0,1)] p-5 sm:p-6 flex flex-col md:flex-row gap-6">
            {result.cover && (
              <div className="w-full md:w-72 shrink-0 space-y-2">
                <div
                  onClick={() => setLightboxUrl(result.cover)}
                  className="aspect-video border-2 border-black bg-black rounded overflow-hidden cursor-pointer relative group shadow-[3px_3px_0px_0px_rgba(0,0,0,1)]"
                  title="Click to preview cover"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={result.cover}
                    alt={result.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                  />
                  {result.durationText && (
                    <span className="absolute bottom-2 right-2 px-1.5 py-0.5 text-xs font-mono font-bold bg-black/85 text-white rounded">
                      {result.durationText}
                    </span>
                  )}
                </div>
                <div className="flex gap-2">
                  <a
                    href={`/api/snapwc/image-download?url=${encodeURIComponent(result.cover)}&name=${encodeURIComponent(result.title + "-cover")}`}
                    className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs font-mono font-bold border-2 border-black bg-teal-50 hover:bg-teal-100 rounded"
                  >
                    <Download className="w-3.5 h-3.5" /> Cover
                  </a>
                  <button
                    type="button"
                    onClick={() => copyText("cover", result.cover!)}
                    className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs font-mono font-bold border-2 border-black bg-white hover:bg-gray-100 rounded"
                  >
                    {copiedKey === "cover" ? (
                      <Check className="w-3.5 h-3.5 text-green-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    URL
                  </button>
                </div>
              </div>
            )}

            <div className="flex-1 min-w-0 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2.5 py-0.5 text-xs font-mono font-bold bg-teal-100 border-2 border-black rounded">
                  {result.platform}
                </span>
                <span className="px-2 py-0.5 text-[11px] font-mono bg-gray-100 border border-gray-400 rounded">
                  Engine: {result.extractor}
                </span>
                {result.uploader && (
                  <span className="text-xs font-mono text-gray-600">by {result.uploader}</span>
                )}
              </div>

              <h2 className="text-xl font-black text-gray-900 leading-snug">{result.title}</h2>

              {result.description && (
                <p className="text-xs text-gray-600 line-clamp-3 whitespace-pre-line">
                  {result.description}
                </p>
              )}

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => copyText("title", result.title)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono font-bold border-2 border-black bg-white hover:bg-gray-100 shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] rounded"
                >
                  {copiedKey === "title" ? (
                    <Check className="w-3.5 h-3.5 text-green-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  Copy Title
                </button>
                {result.description && (
                  <button
                    type="button"
                    onClick={() => copyText("desc", result.description)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono font-bold border-2 border-black bg-white hover:bg-gray-100 shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] rounded"
                  >
                    {copiedKey === "desc" ? (
                      <Check className="w-3.5 h-3.5 text-green-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    Copy Description
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Images / Photo Gallery Grid + ZIP Download */}
          {result.images.length > 0 && (
            <div className="border-4 border-black bg-white shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]">
              <div className="px-4 py-3 border-b-4 border-black bg-pink-100 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-mono font-bold text-sm">
                  <ImageIcon className="w-4 h-4" />
                  <span>Images &amp; Covers ({result.images.length})</span>
                </div>
                {result.images.length > 1 && (
                  <button
                    type="button"
                    onClick={handleDownloadImagesZip}
                    disabled={zippingImages}
                    className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-mono font-bold bg-black text-white rounded hover:bg-gray-800 disabled:opacity-50"
                  >
                    {zippingImages ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Archive className="w-3.5 h-3.5" />
                    )}
                    Download All as ZIP
                  </button>
                )}
              </div>

              <div className="p-4 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
                {result.images.map((img) => (
                  <div
                    key={img.id}
                    className="border-2 border-black rounded overflow-hidden bg-gray-50 flex flex-col"
                  >
                    <div
                      onClick={() => setLightboxUrl(img.url)}
                      className="aspect-video bg-gray-200 cursor-pointer overflow-hidden"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={img.url}
                        alt={img.label}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover hover:scale-105 transition-transform"
                      />
                    </div>
                    <div className="p-2 flex items-center justify-between gap-1 border-t border-gray-200">
                      <span className="text-[11px] font-mono text-gray-600 truncate">
                        {img.width && img.height ? `${img.width}×${img.height}` : img.label}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => copyText(img.id, img.url)}
                          className="p-1 border border-black bg-white rounded hover:bg-gray-100"
                          title="Copy image URL"
                        >
                          {copiedKey === img.id ? (
                            <Check className="w-3 h-3 text-green-600" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                        <a
                          href={`/api/snapwc/image-download?url=${encodeURIComponent(img.url)}&name=${encodeURIComponent(`${result.title}-${img.label}`)}`}
                          className="p-1 border border-black bg-teal-600 text-white rounded hover:bg-teal-700"
                          title="Download image"
                        >
                          <Download className="w-3 h-3" />
                        </a>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Multi-Column Media Formats Grid (Muxed / Video / Audio) */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {renderFormatColumn(
              "Muxed (Video + Audio)",
              <Layers className="w-4 h-4" />,
              "bg-teal-100",
              result.muxed
            )}
            {renderFormatColumn(
              "Video HD (Auto-Merge)",
              <Film className="w-4 h-4" />,
              "bg-blue-100",
              result.videos
            )}
            {renderFormatColumn(
              "Audio & MP3",
              <Music className="w-4 h-4" />,
              "bg-purple-100",
              result.audios
            )}
          </div>

          {/* Subtitles Section with Search Filter */}
          {result.subtitles.length > 0 && (
            <div className="border-4 border-black bg-white shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]">
              <div className="px-4 py-3 border-b-4 border-black bg-green-100 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 font-mono font-bold text-sm">
                  <Subtitles className="w-4 h-4" />
                  <span>Subtitles ({result.subtitles.length})</span>
                </div>
                {result.subtitles.length > 6 && (
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-500" />
                    <input
                      type="text"
                      value={subQuery}
                      onChange={(e) => setSubQuery(e.target.value)}
                      placeholder="Filter language..."
                      className="pl-8 pr-3 py-1 text-xs font-mono border-2 border-black bg-white rounded focus:outline-none"
                    />
                  </div>
                )}
              </div>

              <ul className="divide-y divide-gray-200 max-h-72 overflow-y-auto p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                {filteredSubs.map((s) => {
                  const qs = new URLSearchParams({
                    url: result.sourceUrl,
                    lang: s.lang,
                    auto: s.isAuto ? "1" : "0",
                    title: result.title,
                  });
                  return (
                    <li
                      key={`${s.lang}-${s.isAuto}`}
                      className="p-2.5 border-2 border-black rounded bg-gray-50 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold font-mono truncate">{s.name}</p>
                        <p className="text-[10px] font-mono text-gray-500">{s.lang}</p>
                      </div>
                      <div className="flex gap-1.5 shrink-0">
                        <a
                          href={`/api/snapwc/subtitle?${qs.toString()}&fmt=srt`}
                          className="px-2 py-1 text-[11px] font-mono font-bold border border-black bg-white hover:bg-green-100 rounded"
                        >
                          SRT
                        </a>
                        <a
                          href={`/api/snapwc/subtitle?${qs.toString()}&fmt=vtt`}
                          className="px-2 py-1 text-[11px] font-mono font-bold border border-black bg-white hover:bg-blue-100 rounded"
                        >
                          VTT
                        </a>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Lightbox Image Modal */}
      {lightboxUrl && (
        <div
          onClick={() => setLightboxUrl(null)}
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
        >
          <div className="relative max-w-4xl max-h-[90vh]" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setLightboxUrl(null)}
              className="absolute -top-3 -right-3 w-8 h-8 rounded-full bg-white border-2 border-black flex items-center justify-center shadow"
            >
              <X className="w-4 h-4" />
            </button>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={lightboxUrl}
              alt="Preview"
              referrerPolicy="no-referrer"
              className="max-w-full max-h-[85vh] rounded border-4 border-white shadow-2xl"
            />
          </div>
        </div>
      )}
    </div>
  );
}
