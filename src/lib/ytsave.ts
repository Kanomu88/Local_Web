import fs from "fs";
import path from "path";
import crypto from "crypto";
import { spawn, ChildProcess } from "child_process";
import { sanitizeFilename } from "./utils";

const YTSAVE_DIR = path.join(process.cwd(), ".data", "ytsave");
const TTL_MS = 30 * 60 * 1000;
const NOT_VIDEO_PATH =
  /^\/(?:@|playlist\b|results\b|feed\b|channel\/|c\/|user\/|hashtag\/|browse\/|podcasts\b|gaming\b|premium\b|account\b|embed\/videoseries\b)/i;

export interface YtVideoOption {
  id: string;
  formatId: string;
  label: string;
  height: number;
  fps: number | null;
  ext: string;
  vcodec: string;
  fileSizeBytes: number | null;
  needsMerge: boolean;
  primary: boolean;
}

export interface YtAudioOption {
  id: string;
  formatId: string;
  label: string;
  ext: "M4A" | "MP3";
  abr: number | null;
  fileSizeBytes: number | null;
  language: string | null;
  isTrack: boolean;
  needsConvert: boolean;
  primary: boolean;
}

export interface YtSubtitleOption {
  lang: string;
  name: string;
  isAuto: boolean;
}

export interface YtVideoInfo {
  videoId: string;
  url: string;
  title: string;
  description: string;
  thumbnail: string;
  durationSeconds: number;
  durationText: string;
  author: {
    name: string;
    channelUrl: string | null;
    isVerified: boolean;
  };
  stats: {
    viewsCount: number | null;
    likesCount: number | null;
    commentsCount: number | null;
  };
  videos: YtVideoOption[];
  audios: YtAudioOption[];
  subtitles: YtSubtitleOption[];
}

export interface YtJobState {
  id: string;
  status: "queued" | "running" | "done" | "error" | "cancelled";
  progress: number;
  stepIndex: number;
  steps: string[];
  message: string;
  filePath: string | null;
  filename: string | null;
  fileSizeBytes: number | null;
  error: string | null;
  createdAt: number;
}

interface InternalJob extends YtJobState {
  proc: ChildProcess | null;
  listeners: Set<(state: YtJobState) => void>;
}

declare global {
  // eslint-disable-next-line no-var
  var __ytsaveJobs: Map<string, InternalJob> | undefined;
}

function getJobMap(): Map<string, InternalJob> {
  if (!global.__ytsaveJobs) {
    global.__ytsaveJobs = new Map();
  }
  return global.__ytsaveJobs;
}

function ensureDir() {
  if (!fs.existsSync(YTSAVE_DIR)) {
    fs.mkdirSync(YTSAVE_DIR, { recursive: true });
  }
}

export function cleanupExpiredYtFiles() {
  ensureDir();
  const now = Date.now();
  try {
    for (const entry of fs.readdirSync(YTSAVE_DIR)) {
      const fp = path.join(YTSAVE_DIR, entry);
      const st = fs.statSync(fp);
      if (now - st.mtimeMs > TTL_MS) {
        fs.rmSync(fp, { recursive: true, force: true });
      }
    }
  } catch {
    // ignore
  }
}

export function resolveFfmpegPath(): string | null {
  if (process.env.FFMPEG_PATH && fs.existsSync(process.env.FFMPEG_PATH)) {
    return process.env.FFMPEG_PATH;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const ff = require("ffmpeg-static") as string | null;
    if (ff && fs.existsSync(ff)) return ff;
  } catch {
    // fallback to system PATH
  }
  const localNodeBin = path.join(
    process.cwd(),
    "node_modules",
    "ffmpeg-static",
    process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg"
  );
  if (fs.existsSync(localNodeBin)) return localNodeBin;
  return null;
}

export function resolveYtDlpCommand(): { cmd: string; prefixArgs: string[] } {
  if (process.env.YTDLP_PATH && fs.existsSync(process.env.YTDLP_PATH)) {
    return { cmd: process.env.YTDLP_PATH, prefixArgs: [] };
  }
  const venvLinuxYt = path.join(process.cwd(), ".venv", "bin", "yt-dlp");
  if (fs.existsSync(venvLinuxYt)) return { cmd: venvLinuxYt, prefixArgs: [] };
  if (process.platform === "win32") {
    const pyScript = path.join(
      process.env.LOCALAPPDATA || "",
      "Programs",
      "Python",
      "Python312",
      "Scripts",
      "yt-dlp.exe"
    );
    if (fs.existsSync(pyScript)) return { cmd: pyScript, prefixArgs: [] };
  }
  return { cmd: "yt-dlp", prefixArgs: [] };
}

export function validateYouTubeUrl(raw: string): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: "Please paste a YouTube link." };
  if (trimmed.length > 2048) return { ok: false, error: "URL is too long." };

  let parsed: URL;
  try {
    parsed = new URL(trimmed.startsWith("http") ? trimmed : `https://${trimmed}`);
  } catch {
    return { ok: false, error: "That doesn't look like a valid URL." };
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  const isYt =
    host === "youtube.com" ||
    host === "m.youtube.com" ||
    host === "music.youtube.com" ||
    host === "youtu.be" ||
    host === "youtube-nocookie.com";

  if (!isYt) {
    return {
      ok: false,
      error: "Unsupported link. Please paste a YouTube video, Shorts, or YouTube Music URL.",
    };
  }

  if (NOT_VIDEO_PATH.test(parsed.pathname)) {
    return {
      ok: false,
      error: "Channel, search, and playlist pages aren't supported — please paste a single video link.",
    };
  }

  // Strip playlist query noise if watching a single video
  if (parsed.searchParams.has("v") && parsed.searchParams.has("list")) {
    const vid = parsed.searchParams.get("v")!;
    return { ok: true, url: `https://www.youtube.com/watch?v=${vid}` };
  }

  return { ok: true, url: parsed.toString() };
}

export function formatDurationClock(secs: number): string {
  if (!secs || secs <= 0) return "";
  const total = Math.floor(secs);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

function runCommandCollect(
  cmd: string,
  args: string[],
  timeoutMs = 30_000
): Promise<{ stdout: string; stderr: string; code: number }> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { windowsHide: true });
    let stdout = "";
    let stderr = "";
    let done = false;

    const timer = setTimeout(() => {
      if (!done) {
        done = true;
        child.kill("SIGKILL");
        reject(new Error("Timed out waiting for yt-dlp metadata extraction."));
      }
    }, timeoutMs);

    child.stdout.on("data", (d) => {
      stdout += d.toString("utf-8");
    });
    child.stderr.on("data", (d) => {
      stderr += d.toString("utf-8");
    });
    child.on("error", (err) => {
      if (!done) {
        done = true;
        clearTimeout(timer);
        reject(err);
      }
    });
    child.on("close", (code) => {
      if (!done) {
        done = true;
        clearTimeout(timer);
        resolve({ stdout, stderr, code: code ?? 1 });
      }
    });
  });
}

function resLabel(height: number): string {
  if (height >= 2160) return "2160p (4K)";
  if (height >= 1440) return "1440p (2K)";
  if (height >= 1080) return "1080p (Full HD)";
  if (height >= 720) return "720p (HD)";
  return `${height}p`;
}

export async function extractYouTubeInfo(rawUrl: string): Promise<YtVideoInfo> {
  const valid = validateYouTubeUrl(rawUrl);
  if (!valid.ok) throw new Error(valid.error);

  const { cmd, prefixArgs } = resolveYtDlpCommand();
  const args = [
    ...prefixArgs,
    "--dump-single-json",
    "--no-playlist",
    "--no-warnings",
    "--skip-download",
    valid.url,
  ];

  const { stdout, stderr, code } = await runCommandCollect(cmd, args, 35_000);
  if (code !== 0 || !stdout.trim()) {
    const cleanErr =
      stderr
        .split("\n")
        .filter((l) => l.includes("ERROR:"))
        .pop()
        ?.replace(/^ERROR:\s*(\[youtube\]\s*[^:]+:\s*)?/, "") ||
      "Failed to fetch video info. Make sure the video is public and available.";
    throw new Error(cleanErr);
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const info = JSON.parse(stdout) as Record<string, any>;
  if (info.is_live) {
    throw new Error("Active live streams cannot be downloaded until they end.");
  }

  const durationSeconds = Number(info.duration || 0);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const formats: Array<Record<string, any>> = Array.isArray(info.formats) ? info.formats : [];

  // Find best audio size estimate for DASH MP4 combined size display
  const audioFormats = formats.filter(
    (f) => f.vcodec === "none" && f.acodec && f.acodec !== "none"
  );
  const m4aFormats = audioFormats.filter((f) => f.ext === "m4a" || String(f.acodec).startsWith("mp4a"));
  const bestAudio =
    m4aFormats.sort((a, b) => Number(b.abr || 0) - Number(a.abr || 0))[0] ||
    audioFormats.sort((a, b) => Number(b.abr || 0) - Number(a.abr || 0))[0];
  const bestAudioBytes = Number(bestAudio?.filesize || bestAudio?.filesize_approx || 0);

  // Build deduplicated Video MP4 qualities ranked highest -> lowest
  const byHeight = new Map<number, YtVideoOption>();
  for (const f of formats) {
    if (!f.vcodec || f.vcodec === "none") continue;
    const height = Number(f.height || 0);
    if (height < 144) continue;

    const isMp4 = f.ext === "mp4" || String(f.vcodec).startsWith("avc1") || String(f.vcodec).startsWith("av01");
    const hasAudio = Boolean(f.acodec && f.acodec !== "none");
    const rawSize = Number(f.filesize || f.filesize_approx || 0);
    const totalSize = rawSize > 0 ? rawSize + (hasAudio ? 0 : bestAudioBytes) : null;
    const fps = f.fps ? Math.round(Number(f.fps)) : null;

    const existing = byHeight.get(height);
    // Prefer H.264/MP4 over VP9/AV1 at the same height for universal playback compatibility
    const isH264 = String(f.vcodec).startsWith("avc1");
    const existingIsH264 = existing ? existing.vcodec.startsWith("avc1") : false;

    const shouldReplace =
      !existing ||
      (isH264 && !existingIsH264) ||
      (isMp4 && existing.ext !== "MP4" && !existingIsH264) ||
      (isH264 === existingIsH264 && (fps || 0) > (existing.fps || 0));

    if (shouldReplace) {
      byHeight.set(height, {
        id: `video-${height}`,
        formatId: String(f.format_id),
        label: resLabel(height),
        height,
        fps,
        ext: "MP4",
        vcodec: String(f.vcodec || ""),
        fileSizeBytes: totalSize,
        needsMerge: !hasAudio,
        primary: false,
      });
    }
  }

  const videos = Array.from(byHeight.values()).sort((a, b) => b.height - a.height);
  if (videos.length > 0) {
    const pref1080 = videos.find((v) => v.height === 1080);
    (pref1080 || videos[0]).primary = true;
  }

  // Build Audio options: M4A original + MP3 VBR + multi-language audio tracks
  const audios: YtAudioOption[] = [];
  const seenLangs = new Set<string>();

  // Main M4A qualities (high + smaller if available)
  const mainM4a = m4aFormats
    .filter((f) => !f.language || /original|default/i.test(String(f.format_note || "")))
    .sort((a, b) => Number(b.abr || 0) - Number(a.abr || 0));

  const primaryM4a = mainM4a[0] || bestAudio;
  if (primaryM4a) {
    const abr = Math.round(Number(primaryM4a.abr || 128));
    audios.push({
      id: `audio-m4a-${primaryM4a.format_id}`,
      formatId: String(primaryM4a.format_id),
      label: `M4A · ${abr} kbps`,
      ext: "M4A",
      abr,
      fileSizeBytes: Number(primaryM4a.filesize || primaryM4a.filesize_approx || 0) || null,
      language: null,
      isTrack: false,
      needsConvert: false,
      primary: true,
    });
  }

  if (mainM4a.length > 1) {
    const smallM4a = mainM4a[mainM4a.length - 1];
    if (smallM4a.format_id !== primaryM4a?.format_id) {
      const abr = Math.round(Number(smallM4a.abr || 48));
      audios.push({
        id: `audio-m4a-small-${smallM4a.format_id}`,
        formatId: String(smallM4a.format_id),
        label: `M4A · ${abr} kbps (Smaller)`,
        ext: "M4A",
        abr,
        fileSizeBytes: Number(smallM4a.filesize || smallM4a.filesize_approx || 0) || null,
        language: null,
        isTrack: false,
        needsConvert: false,
        primary: false,
      });
    }
  }

  // MP3 VBR option (converted via ffmpeg)
  audios.push({
    id: "audio-mp3-vbr",
    formatId: primaryM4a ? String(primaryM4a.format_id) : "bestaudio",
    label: "MP3 · VBR (High Quality)",
    ext: "MP3",
    abr: 192,
    fileSizeBytes: durationSeconds > 0 ? Math.round((durationSeconds * 192 * 1000) / 8) : null,
    language: null,
    isTrack: false,
    needsConvert: true,
    primary: false,
  });

  // Multi-language dubbed audio tracks if present
  for (const f of m4aFormats) {
    const lang = typeof f.language === "string" && f.language ? f.language : null;
    if (!lang || seenLangs.has(lang)) continue;
    const note = String(f.format_note || "");
    if (/original/i.test(note)) continue;
    seenLangs.add(lang);
    audios.push({
      id: `audio-track-${lang}-${f.format_id}`,
      formatId: String(f.format_id),
      label: note ? `${lang.toUpperCase()} (${note})` : lang.toUpperCase(),
      ext: "M4A",
      abr: Math.round(Number(f.abr || 128)),
      fileSizeBytes: Number(f.filesize || f.filesize_approx || 0) || null,
      language: lang,
      isTrack: true,
      needsConvert: false,
      primary: false,
    });
  }

  // Subtitles (manual + auto captions)
  const subtitles: YtSubtitleOption[] = [];
  const seenSubLangs = new Set<string>();
  const addSubs = (obj: Record<string, unknown> | undefined, isAuto: boolean) => {
    if (!obj || typeof obj !== "object") return;
    for (const [lang, entries] of Object.entries(obj)) {
      if (lang === "live_chat" || seenSubLangs.has(`${lang}-${isAuto}`)) continue;
      const arr = Array.isArray(entries) ? entries : [];
      const first = arr[0] as { name?: string } | undefined;
      seenSubLangs.add(`${lang}-${isAuto}`);
      subtitles.push({
        lang,
        name: first?.name ? `${first.name}${isAuto ? " (Auto)" : ""}` : `${lang}${isAuto ? " (Auto)" : ""}`,
        isAuto,
      });
    }
  };
  addSubs(info.subtitles, false);
  // Limit auto captions to common languages first to keep list crisp
  const autoObj = info.automatic_captions as Record<string, unknown> | undefined;
  if (autoObj) {
    const priority = ["en", "th", "ja", "ko", "zh-Hans", "zh-Hant", "es", "fr", "de"];
    const picked: Record<string, unknown> = {};
    for (const p of priority) {
      if (autoObj[p]) picked[p] = autoObj[p];
    }
    if (Object.keys(picked).length === 0) {
      for (const k of Object.keys(autoObj).slice(0, 8)) picked[k] = autoObj[k];
    }
    addSubs(picked, true);
  }

  return {
    videoId: String(info.id || ""),
    url: valid.url,
    title: String(info.title || "YouTube Video"),
    description: String(info.description || ""),
    thumbnail: String(info.thumbnail || ""),
    durationSeconds,
    durationText: formatDurationClock(durationSeconds),
    author: {
      name: String(info.uploader || info.channel || ""),
      channelUrl: typeof info.channel_url === "string" ? info.channel_url : null,
      isVerified: Boolean(info.channel_is_verified),
    },
    stats: {
      viewsCount: typeof info.view_count === "number" ? info.view_count : null,
      likesCount: typeof info.like_count === "number" ? info.like_count : null,
      commentsCount: typeof info.comment_count === "number" ? info.comment_count : null,
    },
    videos,
    audios,
    subtitles,
  };
}

function publicJobSnapshot(job: InternalJob): YtJobState {
  return {
    id: job.id,
    status: job.status,
    progress: job.progress,
    stepIndex: job.stepIndex,
    steps: job.steps,
    message: job.message,
    filePath: job.filePath,
    filename: job.filename,
    fileSizeBytes: job.fileSizeBytes,
    error: job.error,
    createdAt: job.createdAt,
  };
}

function notifyJob(job: InternalJob) {
  const snap = publicJobSnapshot(job);
  for (const fn of job.listeners) {
    try {
      fn(snap);
    } catch {
      // ignore
    }
  }
}

export function startDownloadJob(params: {
  url: string;
  kind: "video" | "audio";
  formatId?: string;
  height?: number;
  audioExt?: "M4A" | "MP3";
  title?: string;
}): YtJobState {
  ensureDir();
  cleanupExpiredYtFiles();

  const valid = validateYouTubeUrl(params.url);
  if (!valid.ok) throw new Error(valid.error);

  const id = crypto.randomUUID();
  const jobDir = path.join(YTSAVE_DIR, id);
  fs.mkdirSync(jobDir, { recursive: true });

  const safeTitle = sanitizeFilename(params.title || "youtube-video", "youtube-video");
  const isMp3 = params.kind === "audio" && params.audioExt === "MP3";
  const isVideo = params.kind === "video";
  const steps = isVideo
    ? ["Video", "Audio", "Merge", "Done"]
    : isMp3
      ? ["Audio", "Convert", "Done"]
      : ["Audio", "Save", "Done"];

  const job: InternalJob = {
    id,
    status: "running",
    progress: 1,
    stepIndex: 0,
    steps,
    message: "Starting download...",
    filePath: null,
    filename: null,
    fileSizeBytes: null,
    error: null,
    createdAt: Date.now(),
    proc: null,
    listeners: new Set(),
  };

  getJobMap().set(id, job);

  const { cmd, prefixArgs } = resolveYtDlpCommand();
  const ffmpegPath = resolveFfmpegPath();
  const outTemplate = path.join(jobDir, `${safeTitle}.%(ext)s`);

  const args: string[] = [
    ...prefixArgs,
    "--no-playlist",
    "--newline",
    "--no-warnings",
    "-o",
    outTemplate,
  ];

  if (ffmpegPath) {
    args.push("--ffmpeg-location", ffmpegPath);
  }

  if (isVideo) {
    const h = params.height || 1080;
    const fmtExpr = params.formatId
      ? `${params.formatId}+bestaudio[ext=m4a]/${params.formatId}+bestaudio/bestvideo[height<=${h}]+bestaudio/best[height<=${h}]`
      : `bestvideo[height<=${h}][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=${h}]+bestaudio/best[height<=${h}]`;
    args.push("-f", fmtExpr, "--merge-output-format", "mp4");
  } else if (isMp3) {
    const fmtExpr = params.formatId ? `${params.formatId}/bestaudio/best` : "bestaudio/best";
    args.push("-f", fmtExpr, "-x", "--audio-format", "mp3", "--audio-quality", "0");
  } else {
    const fmtExpr = params.formatId
      ? `${params.formatId}/bestaudio[ext=m4a]/bestaudio`
      : "bestaudio[ext=m4a]/bestaudio";
    args.push("-f", fmtExpr);
  }

  args.push(valid.url);

  const proc = spawn(cmd, args, { windowsHide: true });
  job.proc = proc;

  let downloadPhase = 0; // 0 = first stream (video or audio), 1 = second stream (audio for video merge)
  let stderrTail = "";

  const handleLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed) return;

    if (trimmed.startsWith("[download] Destination:")) {
      if (isVideo) {
        downloadPhase++;
        if (downloadPhase === 1) {
          job.stepIndex = 0;
          job.message = "Downloading video stream...";
        } else {
          job.stepIndex = 1;
          job.message = "Downloading audio stream...";
        }
      } else {
        job.stepIndex = 0;
        job.message = "Downloading audio...";
      }
      notifyJob(job);
      return;
    }

    const pctMatch = trimmed.match(/\[download\]\s+(\d+(?:\.\d+)?)%/);
    if (pctMatch) {
      const rawPct = parseFloat(pctMatch[1]);
      if (isVideo) {
        // Video stream = 0..55%, Audio stream = 55..82%, Merge = 82..99%
        if (downloadPhase <= 1) {
          job.stepIndex = 0;
          job.progress = Math.max(2, Math.min(55, Math.round(rawPct * 0.55)));
          job.message = `Downloading video (${Math.round(rawPct)}%)`;
        } else {
          job.stepIndex = 1;
          job.progress = Math.max(56, Math.min(82, Math.round(55 + rawPct * 0.27)));
          job.message = `Downloading audio (${Math.round(rawPct)}%)`;
        }
      } else if (isMp3) {
        job.stepIndex = 0;
        job.progress = Math.max(2, Math.min(72, Math.round(rawPct * 0.72)));
        job.message = `Downloading audio (${Math.round(rawPct)}%)`;
      } else {
        job.stepIndex = 0;
        job.progress = Math.max(2, Math.min(95, Math.round(rawPct * 0.95)));
        job.message = `Downloading audio (${Math.round(rawPct)}%)`;
      }
      notifyJob(job);
      return;
    }

    if (trimmed.includes("[Merger]") || trimmed.includes("Merging formats")) {
      job.stepIndex = 2;
      job.progress = 88;
      job.message = "Merging video & audio with FFmpeg...";
      notifyJob(job);
      return;
    }

    if (trimmed.includes("[ExtractAudio]") || trimmed.includes("Converting")) {
      job.stepIndex = 1;
      job.progress = 84;
      job.message = "Converting to MP3 (VBR)...";
      notifyJob(job);
    }
  };

  let outBuf = "";
  proc.stdout.on("data", (chunk) => {
    outBuf += chunk.toString("utf-8");
    const lines = outBuf.split(/\r?\n/);
    outBuf = lines.pop() || "";
    lines.forEach(handleLine);
  });

  proc.stderr.on("data", (chunk) => {
    const s = chunk.toString("utf-8");
    stderrTail = (stderrTail + s).slice(-1500);
    s.split(/\r?\n/).forEach(handleLine);
  });

  proc.on("close", (code) => {
    job.proc = null;
    if (job.status === "cancelled") {
      fs.rmSync(jobDir, { recursive: true, force: true });
      notifyJob(job);
      return;
    }

    if (code !== 0) {
      job.status = "error";
      const errLine =
        stderrTail
          .split("\n")
          .filter((l) => l.includes("ERROR:"))
          .pop()
          ?.replace(/^ERROR:\s*/, "") || `Download process exited with code ${code}`;
      job.error = errLine;
      job.message = "Download failed";
      fs.rmSync(jobDir, { recursive: true, force: true });
      notifyJob(job);
      return;
    }

    // Locate output file in jobDir
    try {
      const files = fs
        .readdirSync(jobDir)
        .filter((f) => !f.endsWith(".part") && !f.endsWith(".ytdl"))
        .map((f) => ({
          name: f,
          fp: path.join(jobDir, f),
          size: fs.statSync(path.join(jobDir, f)).size,
        }))
        .sort((a, b) => b.size - a.size);

      if (files.length === 0) {
        throw new Error("Output file was not created.");
      }

      const best = files[0];
      job.status = "done";
      job.progress = 100;
      job.stepIndex = job.steps.length - 1;
      job.filePath = best.fp;
      job.filename = best.name;
      job.fileSizeBytes = best.size;
      job.message = "Ready to save!";
      notifyJob(job);
    } catch (err) {
      job.status = "error";
      job.error = err instanceof Error ? err.message : "Failed to locate output file";
      notifyJob(job);
    }
  });

  proc.on("error", (err) => {
    job.proc = null;
    job.status = "error";
    job.error = err.message;
    notifyJob(job);
  });

  return publicJobSnapshot(job);
}

export function getYtJob(id: string): YtJobState | null {
  const j = getJobMap().get(id);
  return j ? publicJobSnapshot(j) : null;
}

export function subscribeYtJob(
  id: string,
  cb: (state: YtJobState) => void
): (() => void) | null {
  const j = getJobMap().get(id);
  if (!j) return null;
  j.listeners.add(cb);
  cb(publicJobSnapshot(j));
  return () => {
    j.listeners.delete(cb);
  };
}

export function cancelYtJob(id: string): boolean {
  const j = getJobMap().get(id);
  if (!j) return false;
  j.status = "cancelled";
  j.message = "Cancelled";
  if (j.proc) {
    try {
      j.proc.kill("SIGTERM");
    } catch {
      // ignore
    }
    j.proc = null;
  }
  notifyJob(j);
  return true;
}

export async function downloadYouTubeSubtitle(params: {
  url: string;
  lang: string;
  format: "srt" | "vtt";
  isAuto?: boolean;
  title?: string;
}): Promise<{ content: Buffer; filename: string; mime: string }> {
  const valid = validateYouTubeUrl(params.url);
  if (!valid.ok) throw new Error(valid.error);

  ensureDir();
  const tempDir = path.join(YTSAVE_DIR, `sub-${crypto.randomUUID()}`);
  fs.mkdirSync(tempDir, { recursive: true });

  try {
    const { cmd, prefixArgs } = resolveYtDlpCommand();
    const ffmpegPath = resolveFfmpegPath();
    const args = [
      ...prefixArgs,
      "--skip-download",
      "--no-playlist",
      params.isAuto ? "--write-auto-subs" : "--write-subs",
      "--sub-langs",
      params.lang,
      "--convert-subs",
      params.format,
      "-o",
      path.join(tempDir, "sub.%(ext)s"),
    ];
    if (ffmpegPath) args.push("--ffmpeg-location", ffmpegPath);
    args.push(valid.url);

    const { code, stderr } = await runCommandCollect(cmd, args, 25_000);
    if (code !== 0) {
      throw new Error(stderr || "Failed to download subtitle");
    }

    const subFile = fs
      .readdirSync(tempDir)
      .find((f) => f.endsWith(`.${params.format}`) || f.endsWith(".vtt") || f.endsWith(".srt"));
    if (!subFile) {
      throw new Error("Subtitle file not available for this language.");
    }

    const content = fs.readFileSync(path.join(tempDir, subFile));
    const safeTitle = sanitizeFilename(params.title || "subtitles", "subtitles");
    const ext = subFile.endsWith(".srt") ? "srt" : "vtt";
    return {
      content,
      filename: `${safeTitle}.${params.lang}.${ext}`,
      mime: ext === "srt" ? "application/x-subrip; charset=utf-8" : "text/vtt; charset=utf-8",
    };
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}
