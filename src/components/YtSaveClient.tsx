"use client";

import { useState, useRef, useEffect } from "react";
import {
  ClipboardPaste,
  X,
  Download,
  Loader2,
  Play,
  Eye,
  Heart,
  MessageCircle,
  Clock,
  CheckCircle2,
  Square,
  RefreshCw,
  AlertCircle,
  Film,
  Music,
  Subtitles,
  ExternalLink,
  BadgeCheck,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import type {
  YtVideoInfo,
  YtVideoOption,
  YtAudioOption,
} from "@/lib/ytsave";
import { formatBytes, getCookieClient } from "@/lib/utils";

type ResultTab = "video" | "audio" | "subtitles";

interface RowJobState {
  jobId: string;
  status: "queued" | "running" | "done" | "error" | "cancelled";
  progress: number;
  stepIndex: number;
  steps: string[];
  message: string;
  filename: string | null;
  fileSizeBytes: number | null;
  downloadUrl: string | null;
  error: string | null;
}

function formatCompact(n: number): string {
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

export function YtSaveClient() {
  const [urlInput, setUrlInput] = useState("");
  const [loadingInfo, setLoadingInfo] = useState(false);
  const [infoError, setInfoError] = useState<string | null>(null);
  const [videoInfo, setVideoInfo] = useState<YtVideoInfo | null>(null);
  const [activeTab, setActiveTab] = useState<ResultTab>("video");
  const [descExpanded, setDescExpanded] = useState(false);
  const [showMoreTracks, setShowMoreTracks] = useState(false);

  // Per-row job states keyed by option id
  const [rowJobs, setRowJobs] = useState<Record<string, RowJobState>>({});
  const [activeRowId, setActiveRowId] = useState<string | null>(null);
  const eventSourcesRef = useRef<Record<string, EventSource>>({});
  const inputRef = useRef<HTMLInputElement>(null);

  // Clean up any open SSE connections on unmount
  useEffect(() => {
    const map = eventSourcesRef.current;
    return () => {
      Object.values(map).forEach((es) => es.close());
    };
  }, []);

  const closeAllStreams = () => {
    Object.values(eventSourcesRef.current).forEach((es) => es.close());
    eventSourcesRef.current = {};
  };

  const triggerFileDownload = (url: string, filename?: string | null) => {
    const a = document.createElement("a");
    a.href = url;
    if (filename) a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const ensureCsrf = async (): Promise<string> => {
    let csrf = getCookieClient("csrf-token");
    if (!csrf) {
      await fetch("/", { method: "HEAD" }).catch(() => {});
      csrf = getCookieClient("csrf-token");
    }
    return csrf || "";
  };

  const fetchInfo = async (targetUrl?: string) => {
    const raw = (targetUrl ?? urlInput).trim();
    if (!raw) {
      setInfoError("Please paste a YouTube link first.");
      return;
    }

    closeAllStreams();
    setRowJobs({});
    setActiveRowId(null);
    setInfoError(null);
    setVideoInfo(null);
    setDescExpanded(false);
    setShowMoreTracks(false);
    setLoadingInfo(true);

    try {
      const csrf = await ensureCsrf();
      const res = await fetch("/api/ytsave/info", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(csrf ? { "X-CSRF-Token": csrf } : {}),
        },
        body: JSON.stringify({ url: raw }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `Failed to fetch video info (${res.status})`);
      }

      const info = data.info as YtVideoInfo;
      setVideoInfo(info);
      setActiveTab(info.videos.length > 0 ? "video" : info.audios.length > 0 ? "audio" : "subtitles");
    } catch (err) {
      setInfoError(err instanceof Error ? err.message : "Could not load YouTube video.");
    } finally {
      setLoadingInfo(false);
    }
  };

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text?.trim()) {
        setUrlInput(text.trim());
        setInfoError(null);
        inputRef.current?.focus();
      }
    } catch {
      inputRef.current?.focus();
    }
  };

  const startRowJob = async (
    rowId: string,
    payload: {
      kind: "video" | "audio";
      formatId: string;
      height?: number;
      audioExt?: "M4A" | "MP3";
    }
  ) => {
    if (!videoInfo) return;
    if (activeRowId && activeRowId !== rowId) return;

    setActiveRowId(rowId);
    setRowJobs((prev) => ({
      ...prev,
      [rowId]: {
        jobId: "",
        status: "queued",
        progress: 0,
        stepIndex: 0,
        steps:
          payload.kind === "video"
            ? ["Video", "Audio", "Merge", "Done"]
            : payload.audioExt === "MP3"
              ? ["Audio", "Convert", "Done"]
              : ["Audio", "Save", "Done"],
        message: "Starting job...",
        filename: null,
        fileSizeBytes: null,
        downloadUrl: null,
        error: null,
      },
    }));

    try {
      const csrf = await ensureCsrf();
      const res = await fetch("/api/ytsave/job", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(csrf ? { "X-CSRF-Token": csrf } : {}),
        },
        body: JSON.stringify({
          url: videoInfo.url,
          title: videoInfo.title,
          ...payload,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Could not start download");
      }

      const jobId = data.job.id as string;
      setRowJobs((prev) => ({
        ...prev,
        [rowId]: {
          ...prev[rowId],
          jobId,
          status: "running",
          steps: data.job.steps,
        },
      }));

      // Subscribe to SSE progress stream
      const es = new EventSource(`/api/ytsave/job/${jobId}/events`);
      eventSourcesRef.current[rowId] = es;

      es.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data);
          setRowJobs((prev) => ({
            ...prev,
            [rowId]: {
              jobId,
              status: msg.status,
              progress: msg.progress ?? 0,
              stepIndex: msg.stepIndex ?? 0,
              steps: msg.steps || prev[rowId]?.steps || [],
              message: msg.message || "",
              filename: msg.filename || null,
              fileSizeBytes: msg.fileSizeBytes ?? null,
              downloadUrl: msg.downloadUrl || null,
              error: msg.error || null,
            },
          }));

          if (msg.status === "done") {
            es.close();
            delete eventSourcesRef.current[rowId];
            setActiveRowId((cur) => (cur === rowId ? null : cur));
            if (msg.downloadUrl) {
              triggerFileDownload(msg.downloadUrl, msg.filename);
            }
          } else if (msg.status === "error" || msg.status === "cancelled") {
            es.close();
            delete eventSourcesRef.current[rowId];
            setActiveRowId((cur) => (cur === rowId ? null : cur));
          }
        } catch {
          // ignore malformed SSE
        }
      };

      es.onerror = () => {
        es.close();
        delete eventSourcesRef.current[rowId];
        setActiveRowId((cur) => (cur === rowId ? null : cur));
      };
    } catch (err) {
      setRowJobs((prev) => ({
        ...prev,
        [rowId]: {
          ...prev[rowId],
          status: "error",
          error: err instanceof Error ? err.message : "Download failed",
        },
      }));
      setActiveRowId(null);
    }
  };

  const stopRowJob = async (rowId: string) => {
    const job = rowJobs[rowId];
    if (eventSourcesRef.current[rowId]) {
      eventSourcesRef.current[rowId].close();
      delete eventSourcesRef.current[rowId];
    }
    if (job?.jobId) {
      await fetch(`/api/ytsave/job/${job.jobId}`, { method: "DELETE" }).catch(() => {});
    }
    setRowJobs((prev) => {
      const next = { ...prev };
      delete next[rowId];
      return next;
    });
    setActiveRowId((cur) => (cur === rowId ? null : cur));
  };

  const resetAll = () => {
    closeAllStreams();
    setUrlInput("");
    setVideoInfo(null);
    setInfoError(null);
    setRowJobs({});
    setActiveRowId(null);
    setTimeout(() => inputRef.current?.focus(), 50);
  };

  const renderJobPanel = (rowId: string, label: string) => {
    const job = rowJobs[rowId];
    if (!job || job.status === "cancelled") return null;

    if (job.status === "error") {
      return (
        <div className="mt-3 p-3 bg-red-50 border-2 border-red-600 rounded text-xs text-red-700 font-mono flex items-center justify-between gap-2">
          <span>Error: {job.error || "Download failed"}</span>
        </div>
      );
    }

    const isDone = job.status === "done";

    return (
      <div
        className={`mt-3 p-4 border-2 border-black rounded-lg ${
          isDone ? "bg-green-50" : "bg-gray-50"
        }`}
      >
        <div className="flex items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xs sm:text-sm font-bold font-mono truncate">
              {isDone ? `${label} is ready` : job.message || `Preparing ${label}...`}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-xs font-mono font-bold text-gray-700">
              {isDone && job.fileSizeBytes
                ? formatBytes(job.fileSizeBytes)
                : `${job.progress}%`}
            </span>
            {!isDone && (
              <button
                type="button"
                onClick={() => stopRowJob(rowId)}
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-mono font-bold border-2 border-black bg-white hover:bg-red-50 text-red-700 rounded"
              >
                <Square className="w-3 h-3 fill-current" /> Stop
              </button>
            )}
          </div>
        </div>

        {/* Progress Bar */}
        <div className="w-full h-3 bg-gray-200 border-2 border-black overflow-hidden rounded-sm mb-3">
          <div
            className={`h-full transition-all duration-300 ${
              isDone ? "bg-green-600" : "bg-blue-600"
            }`}
            style={{ width: `${Math.max(isDone ? 100 : 4, job.progress)}%` }}
          />
        </div>

        {/* Multi-step pipeline matching YTSave */}
        <ol className="flex flex-wrap items-center gap-2 text-xs font-mono">
          {job.steps.map((stepName, idx) => {
            const completed = isDone || idx < job.stepIndex;
            const current = !isDone && idx === job.stepIndex;
            return (
              <li
                key={stepName}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border ${
                  completed
                    ? "bg-green-100 border-green-600 text-green-900 font-bold"
                    : current
                      ? "bg-blue-100 border-blue-600 text-blue-900 font-bold"
                      : "bg-white border-gray-300 text-gray-500"
                }`}
              >
                {completed ? (
                  <CheckCircle2 className="w-3 h-3 text-green-700" />
                ) : current ? (
                  <Loader2 className="w-3 h-3 animate-spin text-blue-700" />
                ) : (
                  <span className="w-3 text-center">{idx + 1}.</span>
                )}
                <span>{stepName}</span>
              </li>
            );
          })}
        </ol>

        {isDone && job.downloadUrl && (
          <div className="mt-3 pt-3 border-t border-green-200 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-green-800 font-mono">
              Download started automatically. If nothing happened, click Save:
            </span>
            <a
              href={job.downloadUrl}
              download={job.filename || undefined}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono font-bold bg-green-600 hover:bg-green-700 text-white border-2 border-black shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] rounded"
            >
              <Download className="w-3.5 h-3.5" />
              Save {job.fileSizeBytes ? `(${formatBytes(job.fileSizeBytes)})` : ""}
            </a>
          </div>
        )}
      </div>
    );
  };

  const renderRowAction = (
    rowId: string,
    isPrimary: boolean,
    onClick: () => void
  ) => {
    const job = rowJobs[rowId];
    const isBusy = job?.status === "running" || job?.status === "queued";
    const isDone = job?.status === "done";
    const isError = job?.status === "error";
    const lockedByOther = Boolean(activeRowId && activeRowId !== rowId);

    if (isDone && job.downloadUrl) {
      return (
        <a
          href={job.downloadUrl}
          download={job.filename || undefined}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-mono font-bold bg-green-600 hover:bg-green-700 text-white border-2 border-black shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] rounded shrink-0"
        >
          <Download className="w-3.5 h-3.5" /> Save
        </a>
      );
    }

    if (isBusy) {
      return (
        <button
          type="button"
          disabled
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-mono font-bold bg-blue-100 text-blue-900 border-2 border-black rounded shrink-0"
        >
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> {job.progress}%
        </button>
      );
    }

    if (isError) {
      return (
        <button
          type="button"
          onClick={onClick}
          disabled={lockedByOther}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-mono font-bold bg-red-600 text-white border-2 border-black shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] rounded shrink-0 disabled:opacity-40"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Retry
        </button>
      );
    }

    return (
      <button
        type="button"
        onClick={onClick}
        disabled={lockedByOther}
        className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-mono font-bold border-2 border-black shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] rounded shrink-0 transition-transform active:translate-x-0.5 active:translate-y-0.5 disabled:opacity-40 ${
          isPrimary
            ? "bg-red-600 hover:bg-red-700 text-white"
            : "bg-white hover:bg-gray-100 text-black"
        }`}
      >
        <Download className="w-3.5 h-3.5" /> Download
      </button>
    );
  };

  const mainAudios = videoInfo ? videoInfo.audios.filter((a) => !a.isTrack) : [];
  const dubbedTracks = videoInfo ? videoInfo.audios.filter((a) => a.isTrack) : [];

  return (
    <div className="container mx-auto max-w-4xl py-10 px-4 sm:px-6 space-y-8">
      {/* Hero */}
      <div className="text-center space-y-3">
        <div className="inline-flex items-center gap-2 px-3 py-1 border-2 border-black bg-red-100 text-red-900 font-mono text-xs font-bold shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]">
          <Play className="w-3.5 h-3.5 fill-red-600 text-red-600" />
          YTSave Local Engine (yt-dlp + FFmpeg)
        </div>
        <h1 className="text-3xl sm:text-5xl font-black font-mono tracking-tight text-black">
          YouTube Video Downloader
        </h1>
        <p className="text-sm sm:text-lg text-gray-600 font-mono max-w-2xl mx-auto">
          Download YouTube videos up to 1080p · 2K · 4K MP4, M4A &amp; MP3 audio, and SRT/VTT
          subtitles — directly on your machine with zero ads or limits.
        </p>
      </div>

      {/* Input Card */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          fetchInfo();
        }}
        className="border-4 border-black bg-white shadow-[6px_6px_0px_0px_rgba(0,0,0,1)] p-5 sm:p-6 space-y-4"
      >
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1 flex items-center">
            <input
              ref={inputRef}
              type="url"
              value={urlInput}
              onChange={(e) => {
                setUrlInput(e.target.value);
                if (infoError) setInfoError(null);
              }}
              placeholder="https://www.youtube.com/watch?v=... or youtu.be/..."
              className="w-full h-12 pl-4 pr-24 text-sm sm:text-base font-mono border-4 border-black shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] bg-white focus:outline-none"
            />
            <div className="absolute right-2 flex items-center gap-1">
              {urlInput ? (
                <button
                  type="button"
                  onClick={() => {
                    setUrlInput("");
                    inputRef.current?.focus();
                  }}
                  className="p-1.5 text-gray-500 hover:text-black rounded hover:bg-gray-100"
                  title="Clear"
                >
                  <X className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handlePaste}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-mono font-bold border-2 border-black bg-gray-100 hover:bg-gray-200 rounded"
                  title="Paste from clipboard"
                >
                  <ClipboardPaste className="w-3.5 h-3.5" /> Paste
                </button>
              )}
            </div>
          </div>

          <button
            type="submit"
            disabled={loadingInfo || !urlInput.trim()}
            className="h-12 px-6 border-4 border-black shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] bg-red-600 hover:bg-red-700 text-white font-mono font-bold uppercase tracking-wider inline-flex items-center justify-center gap-2 transition-transform active:translate-x-0.5 active:translate-y-0.5 disabled:opacity-50 shrink-0"
          >
            {loadingInfo ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" /> Loading...
              </>
            ) : (
              <>
                <Download className="w-4 h-4" /> Download
              </>
            )}
          </button>
        </div>

        <p className="text-xs text-gray-500 font-mono">
          Supports Videos, Shorts, YouTube Music, finished Live streams, and mobile/embed links.
          MP4 high resolutions (1080p–4K) and MP3 are automatically muxed/converted locally via
          FFmpeg.
        </p>
      </form>

      {/* Loading Skeleton */}
      {loadingInfo && (
        <div className="border-4 border-black bg-white shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] p-6 animate-pulse space-y-5">
          <div className="flex flex-col md:flex-row gap-5">
            <div className="w-full md:w-72 aspect-video bg-gray-200 border-2 border-black rounded" />
            <div className="flex-1 space-y-3">
              <div className="h-5 bg-gray-200 rounded w-1/3" />
              <div className="h-7 bg-gray-200 rounded w-5/6" />
              <div className="h-4 bg-gray-200 rounded w-2/3" />
              <div className="flex gap-2 pt-2">
                <div className="h-6 w-20 bg-gray-200 rounded-full" />
                <div className="h-6 w-20 bg-gray-200 rounded-full" />
              </div>
            </div>
          </div>
          <div className="space-y-3 pt-2">
            <div className="h-12 bg-gray-200 rounded" />
            <div className="h-12 bg-gray-200 rounded" />
            <div className="h-12 bg-gray-200 rounded" />
          </div>
        </div>
      )}

      {/* Error Box */}
      {infoError && !loadingInfo && (
        <div className="border-4 border-black bg-red-50 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] p-6 flex items-start gap-4">
          <AlertCircle className="w-6 h-6 text-red-600 shrink-0 mt-0.5" />
          <div className="space-y-2 flex-1">
            <h3 className="font-bold font-mono text-red-900">Could not load video</h3>
            <p className="text-sm text-red-800">{infoError}</p>
            <button
              type="button"
              onClick={() => fetchInfo()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono font-bold border-2 border-black bg-white hover:bg-gray-50 rounded"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Try Again
            </button>
          </div>
        </div>
      )}

      {/* Result Card */}
      {videoInfo && !loadingInfo && (
        <div className="border-4 border-black bg-white shadow-[6px_6px_0px_0px_rgba(0,0,0,1)] overflow-hidden">
          {/* Media Header */}
          <div className="p-5 sm:p-6 border-b-4 border-black bg-gray-50 flex flex-col md:flex-row gap-5">
            <div className="relative w-full md:w-72 shrink-0">
              <div className="aspect-video border-2 border-black bg-black overflow-hidden rounded shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] relative">
                {videoInfo.thumbnail ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={videoInfo.thumbnail}
                    alt={videoInfo.title}
                    className="w-full h-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-white">
                    <Play className="w-10 h-10" />
                  </div>
                )}
                {videoInfo.durationText && (
                  <span className="absolute bottom-2 right-2 px-1.5 py-0.5 text-xs font-mono font-bold bg-black/85 text-white rounded">
                    {videoInfo.durationText}
                  </span>
                )}
              </div>
              <a
                href={videoInfo.url}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 inline-flex items-center gap-1 text-xs font-mono text-blue-700 hover:underline"
              >
                Open on YouTube <ExternalLink className="w-3 h-3" />
              </a>
            </div>

            <div className="flex-1 min-w-0 space-y-2.5">
              {videoInfo.author.name && (
                <div className="flex items-center gap-1.5 text-sm font-semibold text-gray-700">
                  <span className="w-6 h-6 rounded-full bg-red-600 text-white font-mono text-xs font-bold inline-flex items-center justify-center border border-black">
                    {videoInfo.author.name[0]?.toUpperCase()}
                  </span>
                  <span className="truncate">{videoInfo.author.name}</span>
                  {videoInfo.author.isVerified && (
                    <BadgeCheck className="w-4 h-4 text-blue-600 shrink-0" />
                  )}
                </div>
              )}

              <h2 className="text-lg sm:text-xl font-black text-gray-900 leading-snug">
                {videoInfo.title}
              </h2>

              {videoInfo.description && (
                <div>
                  <p
                    className={`text-xs text-gray-600 whitespace-pre-line ${
                      descExpanded ? "" : "line-clamp-2"
                    }`}
                  >
                    {videoInfo.description}
                  </p>
                  {videoInfo.description.length > 140 && (
                    <button
                      type="button"
                      onClick={() => setDescExpanded((v) => !v)}
                      className="mt-1 inline-flex items-center gap-1 text-xs font-mono font-bold text-blue-700 hover:underline"
                    >
                      {descExpanded ? (
                        <>
                          Show less <ChevronUp className="w-3 h-3" />
                        </>
                      ) : (
                        <>
                          See more <ChevronDown className="w-3 h-3" />
                        </>
                      )}
                    </button>
                  )}
                </div>
              )}

              {/* Stats Chips */}
              <div className="flex flex-wrap gap-2 pt-1">
                {videoInfo.durationText && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-mono font-semibold bg-white border-2 border-black rounded-full">
                    <Clock className="w-3 h-3" /> {videoInfo.durationText}
                  </span>
                )}
                {videoInfo.stats.viewsCount !== null && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-mono font-semibold bg-white border-2 border-black rounded-full">
                    <Eye className="w-3 h-3" /> {formatCompact(videoInfo.stats.viewsCount)}
                  </span>
                )}
                {videoInfo.stats.likesCount !== null && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-mono font-semibold bg-white border-2 border-black rounded-full">
                    <Heart className="w-3 h-3" /> {formatCompact(videoInfo.stats.likesCount)}
                  </span>
                )}
                {videoInfo.stats.commentsCount !== null && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-mono font-semibold bg-white border-2 border-black rounded-full">
                    <MessageCircle className="w-3 h-3" />{" "}
                    {formatCompact(videoInfo.stats.commentsCount)}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Segmented Tabs */}
          <div className="grid grid-cols-3 border-b-4 border-black bg-white font-mono">
            <button
              type="button"
              onClick={() => setActiveTab("video")}
              className={`py-3.5 px-3 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors ${
                activeTab === "video"
                  ? "bg-red-100 text-red-900"
                  : "bg-white text-gray-600 hover:bg-gray-50"
              }`}
            >
              <Film className="w-4 h-4" />
              <span>Video</span>
              <span className="px-1.5 py-0.5 text-[10px] rounded-full bg-black text-white">
                {videoInfo.videos.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("audio")}
              className={`py-3.5 px-3 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 border-x-4 border-black transition-colors ${
                activeTab === "audio"
                  ? "bg-blue-100 text-blue-900"
                  : "bg-white text-gray-600 hover:bg-gray-50"
              }`}
            >
              <Music className="w-4 h-4" />
              <span>Audio</span>
              <span className="px-1.5 py-0.5 text-[10px] rounded-full bg-black text-white">
                {videoInfo.audios.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("subtitles")}
              className={`py-3.5 px-3 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors ${
                activeTab === "subtitles"
                  ? "bg-green-100 text-green-900"
                  : "bg-white text-gray-600 hover:bg-gray-50"
              }`}
            >
              <Subtitles className="w-4 h-4" />
              <span>Subtitles</span>
              <span className="px-1.5 py-0.5 text-[10px] rounded-full bg-black text-white">
                {videoInfo.subtitles.length}
              </span>
            </button>
          </div>

          {/* Tab Panels */}
          <div className="p-4 sm:p-6">
            {activeTab === "video" && (
              <ul className="divide-y-2 divide-gray-200">
                {videoInfo.videos.length === 0 ? (
                  <li className="py-8 text-center text-sm text-gray-500 font-mono">
                    No video streams available for this URL.
                  </li>
                ) : (
                  videoInfo.videos.map((v: YtVideoOption) => (
                    <li key={v.id} className="py-3.5 first:pt-0 last:pb-0">
                      <div className="flex items-center justify-between gap-4">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold font-mono text-sm sm:text-base text-gray-900">
                              {v.label}
                            </span>
                            {v.primary && (
                              <span className="px-2 py-0.5 text-[10px] font-mono font-bold uppercase bg-yellow-100 border border-black rounded">
                                Recommended
                              </span>
                            )}
                            {v.needsMerge && (
                              <span className="px-2 py-0.5 text-[10px] font-mono bg-gray-100 border border-gray-300 text-gray-700 rounded">
                                Video + Audio Merge
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-gray-500 font-mono mt-0.5">
                            {[
                              v.ext,
                              v.fps ? `${v.fps} fps` : null,
                              v.fileSizeBytes ? `~${formatBytes(v.fileSizeBytes)}` : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        </div>

                        {renderRowAction(v.id, v.primary, () =>
                          startRowJob(v.id, {
                            kind: "video",
                            formatId: v.formatId,
                            height: v.height,
                          })
                        )}
                      </div>
                      {renderJobPanel(v.id, `${v.label} MP4`)}
                    </li>
                  ))
                )}
              </ul>
            )}

            {activeTab === "audio" && (
              <div className="space-y-4">
                <ul className="divide-y-2 divide-gray-200">
                  {mainAudios.map((a: YtAudioOption) => (
                    <li key={a.id} className="py-3.5 first:pt-0 last:pb-0">
                      <div className="flex items-center justify-between gap-4">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold font-mono text-sm sm:text-base text-gray-900">
                              {a.label}
                            </span>
                            {a.needsConvert ? (
                              <span className="px-2 py-0.5 text-[10px] font-mono bg-purple-100 border border-purple-400 text-purple-900 rounded">
                                Converted via FFmpeg
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 text-[10px] font-mono bg-green-100 border border-green-400 text-green-900 rounded">
                                Original Audio
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-gray-500 font-mono mt-0.5">
                            {[
                              a.ext,
                              a.needsConvert
                                ? "Universal compatibility (older players & car stereos)"
                                : "Fastest · Lossless remux from YouTube",
                              a.fileSizeBytes ? `~${formatBytes(a.fileSizeBytes)}` : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        </div>

                        {renderRowAction(a.id, a.primary, () =>
                          startRowJob(a.id, {
                            kind: "audio",
                            formatId: a.formatId,
                            audioExt: a.ext,
                          })
                        )}
                      </div>
                      {renderJobPanel(a.id, a.label)}
                    </li>
                  ))}
                </ul>

                {dubbedTracks.length > 0 && (
                  <div className="pt-2 border-t-2 border-gray-200">
                    <button
                      type="button"
                      onClick={() => setShowMoreTracks((s) => !s)}
                      className="inline-flex items-center gap-1.5 text-xs font-mono font-bold text-blue-700 hover:underline"
                    >
                      {showMoreTracks ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                      More audio languages ({dubbedTracks.length})
                    </button>

                    {showMoreTracks && (
                      <ul className="mt-3 divide-y divide-gray-200 border-2 border-black rounded p-3 bg-gray-50">
                        {dubbedTracks.map((t) => (
                          <li key={t.id} className="py-2.5 first:pt-0 last:pb-0">
                            <div className="flex items-center justify-between gap-3">
                              <div>
                                <span className="font-bold font-mono text-sm">{t.label}</span>
                                <p className="text-xs text-gray-500 font-mono">
                                  {t.ext}
                                  {t.fileSizeBytes ? ` · ~${formatBytes(t.fileSizeBytes)}` : ""}
                                </p>
                              </div>
                              {renderRowAction(t.id, false, () =>
                                startRowJob(t.id, {
                                  kind: "audio",
                                  formatId: t.formatId,
                                  audioExt: "M4A",
                                })
                              )}
                            </div>
                            {renderJobPanel(t.id, t.label)}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            )}

            {activeTab === "subtitles" && (
              <ul className="divide-y-2 divide-gray-200">
                {videoInfo.subtitles.length === 0 ? (
                  <li className="py-8 text-center text-sm text-gray-500 font-mono">
                    No subtitles or captions available for this video.
                  </li>
                ) : (
                  videoInfo.subtitles.map((s) => {
                    const baseQs = new URLSearchParams({
                      url: videoInfo.url,
                      lang: s.lang,
                      auto: s.isAuto ? "1" : "0",
                      title: videoInfo.title,
                    });
                    return (
                      <li
                        key={`${s.lang}-${s.isAuto}`}
                        className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                      >
                        <div>
                          <span className="font-bold font-mono text-sm text-gray-900">
                            {s.name}
                          </span>
                          <p className="text-xs text-gray-500 font-mono">Code: {s.lang}</p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <a
                            href={`/api/ytsave/subtitle?${baseQs.toString()}&fmt=srt`}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-mono font-bold border-2 border-black bg-white hover:bg-green-50 shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] rounded"
                          >
                            <Download className="w-3.5 h-3.5" /> SRT
                          </a>
                          <a
                            href={`/api/ytsave/subtitle?${baseQs.toString()}&fmt=vtt`}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-mono font-bold border-2 border-black bg-white hover:bg-blue-50 shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] rounded"
                          >
                            <Download className="w-3.5 h-3.5" /> VTT
                          </a>
                        </div>
                      </li>
                    );
                  })
                )}
              </ul>
            )}

            <div className="mt-6 pt-4 border-t-2 border-gray-200 flex justify-center">
              <button
                type="button"
                onClick={resetAll}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-mono font-bold border-2 border-black bg-gray-100 hover:bg-gray-200 shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] rounded"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Download Another Video
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
