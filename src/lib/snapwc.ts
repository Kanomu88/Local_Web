import fs from "fs";
import path from "path";
import crypto from "crypto";
import { spawn, ChildProcess } from "child_process";
import { resolveFfmpegPath, resolveYtDlpCommand, formatDurationClock } from "./ytsave";
import { sanitizeFilename } from "./utils";

const SNAPWC_DIR = path.join(process.cwd(), ".data", "snapwc");
const TTL_MS = 30 * 60 * 1000;

export interface SnapMediaFormat {
  id: string;
  formatId: string;
  label: string;
  ext: string;
  resolution: string | null;
  height: number;
  fps: number | null;
  abr: number | null;
  fileSizeBytes: number | null;
  directUrl: string | null;
  isStream: boolean; // m3u8 / dash
  category: "muxed" | "video" | "audio";
  needsConvertMp3?: boolean;
}

export interface SnapImageItem {
  id: string;
  url: string;
  width: number | null;
  height: number | null;
  label: string;
}

export interface SnapSubtitleItem {
  lang: string;
  name: string;
  isAuto: boolean;
}

export interface SnapParseResult {
  sourceUrl: string;
  platform: string;
  title: string;
  description: string;
  cover: string | null;
  uploader: string | null;
  durationText: string;
  muxed: SnapMediaFormat[];
  videos: SnapMediaFormat[];
  audios: SnapMediaFormat[];
  images: SnapImageItem[];
  subtitles: SnapSubtitleItem[];
  extractor: "yt-dlp" | "html-opengraph";
}

export interface SnapJobState {
  id: string;
  status: "running" | "done" | "error" | "cancelled";
  progress: number;
  message: string;
  filePath: string | null;
  filename: string | null;
  fileSizeBytes: number | null;
  error: string | null;
  createdAt: number;
}

interface InternalSnapJob extends SnapJobState {
  proc: ChildProcess | null;
  listeners: Set<(s: SnapJobState) => void>;
}

declare global {
  // eslint-disable-next-line no-var
  var __snapwcJobs: Map<string, InternalSnapJob> | undefined;
}

function getSnapJobMap(): Map<string, InternalSnapJob> {
  if (!global.__snapwcJobs) global.__snapwcJobs = new Map();
  return global.__snapwcJobs;
}

function ensureDir() {
  if (!fs.existsSync(SNAPWC_DIR)) fs.mkdirSync(SNAPWC_DIR, { recursive: true });
}

function cleanupExpired() {
  ensureDir();
  const now = Date.now();
  try {
    for (const entry of fs.readdirSync(SNAPWC_DIR)) {
      const fp = path.join(SNAPWC_DIR, entry);
      if (now - fs.statSync(fp).mtimeMs > TTL_MS) {
        fs.rmSync(fp, { recursive: true, force: true });
      }
    }
  } catch {
    // ignore
  }
}

/**
 * Extracts the first HTTP(S) URL from raw pasted text (e.g. TikTok/Douyin/X share text).
 */
export function extractFirstUrlFromText(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const match = trimmed.match(/https?:\/\/[^\s"'<>()\[\]{}]+/i);
  if (match) {
    // Strip trailing punctuation like comma/period from prose
    const cleaned = match[0].replace(/[.,;!?]+$/, "");
    try {
      const u = new URL(cleaned);
      if (u.protocol === "http:" || u.protocol === "https:") return u.toString();
    } catch {
      return null;
    }
  }

  // Try bare domain like tiktok.com/... or x.com/...
  if (/^[a-z0-9.-]+\.[a-z]{2,}\//i.test(trimmed)) {
    try {
      return new URL(`https://${trimmed.split(/\s+/)[0]}`).toString();
    } catch {
      return null;
    }
  }

  return null;
}

export function detectPlatform(urlStr: string): string {
  try {
    const h = new URL(urlStr).hostname.toLowerCase().replace(/^www\./, "");
    if (h.includes("tiktok.")) return "TikTok";
    if (h.includes("douyin.")) return "Douyin";
    if (h === "x.com" || h.includes("twitter.") || h === "t.co") return "X (Twitter)";
    if (h.includes("instagram.")) return "Instagram";
    if (h.includes("facebook.") || h.includes("fb.watch") || h.includes("fb.com")) return "Facebook";
    if (h.includes("youtube.") || h === "youtu.be") return "YouTube";
    if (h.includes("reddit.") || h === "redd.it") return "Reddit";
    if (h.includes("pinterest.") || h === "pin.it") return "Pinterest";
    if (h.includes("threads.")) return "Threads";
    if (h.includes("bilibili.") || h === "b23.tv") return "Bilibili";
    if (h.includes("dailymotion.") || h === "dai.ly") return "Dailymotion";
    if (h.includes("soundcloud.")) return "SoundCloud";
    if (h.includes("vimeo.")) return "Vimeo";
    if (h.includes("twitch.")) return "Twitch";
    if (h.includes("xiaohongshu.") || h === "xhslink.com") return "Xiaohongshu";
    if (h.includes("suno.")) return "Suno";
    if (h.includes("vk.com") || h.includes("vkvideo.")) return "VK";
    if (h.includes("ok.ru")) return "OK.ru";
    if (h.includes("bsky.app")) return "Bluesky";
    return h;
  } catch {
    return "Web";
  }
}

function runYtDlpJson(url: string, timeoutMs = 35_000): Promise<Record<string, unknown> | null> {
  return new Promise((resolve) => {
    const { cmd, prefixArgs } = resolveYtDlpCommand();
    const child = spawn(
      cmd,
      [...prefixArgs, "--dump-single-json", "--no-playlist", "--no-warnings", "--skip-download", url],
      { windowsHide: true }
    );
    let stdout = "";
    let done = false;

    const timer = setTimeout(() => {
      if (!done) {
        done = true;
        child.kill("SIGKILL");
        resolve(null);
      }
    }, timeoutMs);

    child.stdout.on("data", (d) => {
      stdout += d.toString("utf-8");
    });
    child.on("error", () => {
      if (!done) {
        done = true;
        clearTimeout(timer);
        resolve(null);
      }
    });
    child.on("close", (code) => {
      if (!done) {
        done = true;
        clearTimeout(timer);
        if (code !== 0 || !stdout.trim()) return resolve(null);
        try {
          resolve(JSON.parse(stdout) as Record<string, unknown>);
        } catch {
          resolve(null);
        }
      }
    });
  });
}

function decodeHtmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'");
}

async function fallbackHtmlParse(url: string, platform: string): Promise<SnapParseResult> {
  const res = await fetch(url, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      Accept: "text/html,application/xhtml+xml,*/*",
    },
    redirect: "follow",
    signal: AbortSignal.timeout(15_000),
  });

  if (!res.ok) {
    throw new Error(`Could not fetch URL (HTTP ${res.status}). The page may require login or block automated access.`);
  }

  const ct = (res.headers.get("content-type") || "").toLowerCase();
  if (ct.startsWith("image/")) {
    return {
      sourceUrl: url,
      platform,
      title: path.basename(new URL(url).pathname) || "Image",
      description: "",
      cover: url,
      uploader: null,
      durationText: "",
      muxed: [],
      videos: [],
      audios: [],
      images: [{ id: "img-0", url, width: null, height: null, label: "Image 1" }],
      subtitles: [],
      extractor: "html-opengraph",
    };
  }

  const html = await res.text();
  const baseUrl = res.url || url;

  const getMeta = (prop: string): string | null => {
    const re1 = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']+)["']`, "i");
    const re2 = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${prop}["']`, "i");
    const m = html.match(re1) || html.match(re2);
    return m ? decodeHtmlEntities(m[1]).trim() : null;
  };

  const titleTag = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title =
    getMeta("og:title") ||
    getMeta("twitter:title") ||
    (titleTag ? decodeHtmlEntities(titleTag[1]).replace(/\s+/g, " ").trim() : "") ||
    platform;

  const description = getMeta("og:description") || getMeta("description") || "";
  const ogImage = getMeta("og:image") || getMeta("twitter:image");
  const ogVideo = getMeta("og:video:secure_url") || getMeta("og:video");

  const imgSet = new Set<string>();
  const addImg = (rawSrc: string | null) => {
    if (!rawSrc || rawSrc.startsWith("data:") || rawSrc.endsWith(".svg")) return;
    try {
      const abs = new URL(rawSrc, baseUrl).toString();
      if (/^https?:\/\//i.test(abs)) imgSet.add(abs);
    } catch {
      // ignore
    }
  };

  addImg(ogImage);

  // Extract additional images from <img> tags (skip tiny icons/trackers)
  const imgRegex = /<img[^>]+src=["']([^"']+)["'][^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = imgRegex.exec(html)) !== null && imgSet.size < 30) {
    const src = m[1];
    if (/logo|icon|avatar|pixel|spacer|1x1|favicon/i.test(src)) continue;
    addImg(src);
  }

  const images: SnapImageItem[] = Array.from(imgSet).map((u, idx) => ({
    id: `img-${idx}`,
    url: u,
    width: null,
    height: null,
    label: `Image ${idx + 1}`,
  }));

  const muxed: SnapMediaFormat[] = [];
  if (ogVideo && /^https?:\/\//i.test(ogVideo)) {
    muxed.push({
      id: "og-video-0",
      formatId: "best",
      label: "Video (OG Stream)",
      ext: ogVideo.includes(".m3u8") ? "M3U8" : "MP4",
      resolution: null,
      height: 0,
      fps: null,
      abr: null,
      fileSizeBytes: null,
      directUrl: ogVideo,
      isStream: ogVideo.includes(".m3u8"),
      category: "muxed",
    });
  }

  if (images.length === 0 && muxed.length === 0) {
    throw new Error(
      "No downloadable media (video, audio, or images) was found on this page. Ensure the post is public."
    );
  }

  return {
    sourceUrl: url,
    platform,
    title,
    description,
    cover: images[0]?.url || null,
    uploader: getMeta("og:site_name"),
    durationText: "",
    muxed,
    videos: [],
    audios: [],
    images,
    subtitles: [],
    extractor: "html-opengraph",
  };
}

export async function parseUniversalMedia(rawInput: string): Promise<SnapParseResult> {
  const extractedUrl = extractFirstUrlFromText(rawInput);
  if (!extractedUrl) {
    throw new Error("No valid URL found. Paste a video/post link or share text containing a URL.");
  }

  const platform = detectPlatform(extractedUrl);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const info = (await runYtDlpJson(extractedUrl)) as Record<string, any> | null;

  if (!info) {
    return fallbackHtmlParse(extractedUrl, platform);
  }

  const title = String(info.title || info.fulltitle || platform);
  const description = String(info.description || "");
  const cover = typeof info.thumbnail === "string" ? info.thumbnail : null;
  const uploader =
    typeof info.uploader === "string"
      ? info.uploader
      : typeof info.channel === "string"
        ? info.channel
        : null;
  const durationSeconds = Number(info.duration || 0);
  const durationText = formatDurationClock(durationSeconds);

  // Collect images (multi-entry galleries / photo slideshows + main cover thumbnails)
  const imageSet = new Map<string, SnapImageItem>();
  const addImage = (url: unknown, w?: unknown, h?: unknown, label?: string) => {
    if (typeof url !== "string" || !/^https?:\/\//i.test(url)) return;
    if (imageSet.has(url)) return;
    const idx = imageSet.size;
    imageSet.set(url, {
      id: `img-${idx}`,
      url,
      width: typeof w === "number" ? w : null,
      height: typeof h === "number" ? h : null,
      label: label || `Image ${idx + 1}`,
    });
  };

  if (Array.isArray(info.entries)) {
    for (const entry of info.entries) {
      if (entry && typeof entry === "object") {
        addImage(entry.thumbnail || entry.url, entry.width, entry.height);
      }
    }
  }
  if (cover) {
    addImage(cover, info.width, info.height, "Cover Thumbnail");
  }
  if (Array.isArray(info.thumbnails)) {
    // Keep highest-resolution unique thumbnails (up to 4)
    const sortedThumbs = [...info.thumbnails]
      .filter((t) => t && typeof t.url === "string" && (Number(t.width || 0) >= 480 || !t.width))
      .sort((a, b) => Number(b.width || 0) - Number(a.width || 0));
    for (const t of sortedThumbs.slice(0, 4)) {
      addImage(t.url, t.width, t.height);
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const formats: Array<Record<string, any>> = Array.isArray(info.formats) ? info.formats : [];

  const muxedMap = new Map<string, SnapMediaFormat>();
  const videoMap = new Map<string, SnapMediaFormat>();
  const audioList: SnapMediaFormat[] = [];

  for (const f of formats) {
    if (!f || typeof f !== "object") continue;
    const ext = String(f.ext || "mp4").toUpperCase();
    if (ext === "MHTML" || f.format_note === "storyboard") continue;

    const hasVideo = Boolean(f.vcodec && f.vcodec !== "none") || Boolean(f.height);
    const hasAudio = Boolean(f.acodec && f.acodec !== "none");
    const height = Number(f.height || 0);
    const width = Number(f.width || 0);
    const fps = f.fps ? Math.round(Number(f.fps)) : null;
    const abr = f.abr ? Math.round(Number(f.abr)) : null;
    const size = Number(f.filesize || f.filesize_approx || 0) || null;
    const proto = String(f.protocol || "").toLowerCase();
    const directUrl = typeof f.url === "string" && /^https?:\/\//i.test(f.url) ? f.url : null;
    const isStream =
      proto.includes("m3u8") ||
      proto.includes("dash") ||
      Boolean(directUrl && (directUrl.includes(".m3u8") || directUrl.includes(".mpd")));
    const resStr = width && height ? `${width}x${height}` : height ? `${height}p` : null;

    if (hasVideo && hasAudio) {
      const key = `${height}-${ext}`;
      const label = height ? `${height}p ${ext}` : `${ext} (Video + Audio)`;
      const existing = muxedMap.get(key);
      if (!existing || (size || 0) > (existing.fileSizeBytes || 0)) {
        muxedMap.set(key, {
          id: `muxed-${f.format_id}`,
          formatId: String(f.format_id),
          label,
          ext,
          resolution: resStr,
          height,
          fps,
          abr,
          fileSizeBytes: size,
          directUrl,
          isStream,
          category: "muxed",
        });
      }
    } else if (hasVideo && !hasAudio) {
      if (height < 144) continue;
      const key = `${height}`;
      const isMp4 = ext === "MP4" || String(f.vcodec || "").startsWith("avc1");
      const existing = videoMap.get(key);
      if (!existing || (isMp4 && existing.ext !== "MP4")) {
        videoMap.set(key, {
          id: `video-${f.format_id}`,
          formatId: String(f.format_id),
          label: `${height}p HD (Auto-Merge MP4)`,
          ext: "MP4",
          resolution: resStr,
          height,
          fps,
          abr: null,
          fileSizeBytes: size,
          directUrl,
          isStream,
          category: "video",
        });
      }
    } else if (!hasVideo && hasAudio) {
      audioList.push({
        id: `audio-${f.format_id}`,
        formatId: String(f.format_id),
        label: abr ? `${ext} · ${abr} kbps` : `${ext} Audio`,
        ext,
        resolution: null,
        height: 0,
        fps: null,
        abr,
        fileSizeBytes: size,
        directUrl,
        isStream,
        category: "audio",
      });
    }
  }

  // Handle single direct URL formats (e.g., some TikTok / X / Suno links where info.url is the file)
  if (muxedMap.size === 0 && videoMap.size === 0 && audioList.length === 0 && typeof info.url === "string") {
    const ext = String(info.ext || "mp4").toUpperCase();
    const isAudioOnly = ["MP3", "M4A", "WAV", "OGG", "OPUS", "FLAC"].includes(ext);
    if (isAudioOnly) {
      audioList.push({
        id: "audio-direct",
        formatId: "bestaudio",
        label: `${ext} Audio`,
        ext,
        resolution: null,
        height: 0,
        fps: null,
        abr: null,
        fileSizeBytes: Number(info.filesize || 0) || null,
        directUrl: info.url,
        isStream: info.url.includes(".m3u8"),
        category: "audio",
      });
    } else {
      muxedMap.set("direct", {
        id: "muxed-direct",
        formatId: "best",
        label: `${ext} (Best Quality)`,
        ext,
        resolution: info.height ? `${info.height}p` : null,
        height: Number(info.height || 0),
        fps: null,
        abr: null,
        fileSizeBytes: Number(info.filesize || 0) || null,
        directUrl: info.url,
        isStream: info.url.includes(".m3u8"),
        category: "muxed",
      });
    }
  }

  const muxed = Array.from(muxedMap.values()).sort((a, b) => b.height - a.height);
  const videos = Array.from(videoMap.values()).sort((a, b) => b.height - a.height);

  // Deduplicate audios by ext+abr and append an MP3 VBR conversion option
  const audioSeen = new Set<string>();
  const audios = audioList
    .sort((a, b) => (b.abr || 0) - (a.abr || 0))
    .filter((a) => {
      const k = `${a.ext}-${a.abr || 0}`;
      if (audioSeen.has(k)) return false;
      audioSeen.add(k);
      return true;
    })
    .slice(0, 6);

  if (muxed.length > 0 || videos.length > 0 || audios.length > 0) {
    audios.push({
      id: "audio-mp3-convert",
      formatId: "bestaudio/best",
      label: "MP3 · High Quality (FFmpeg Convert)",
      ext: "MP3",
      resolution: null,
      height: 0,
      fps: null,
      abr: 192,
      fileSizeBytes: durationSeconds > 0 ? Math.round((durationSeconds * 192 * 1000) / 8) : null,
      directUrl: null,
      isStream: false,
      category: "audio",
      needsConvertMp3: true,
    });
  }

  // Subtitles
  const subtitles: SnapSubtitleItem[] = [];
  const seenSub = new Set<string>();
  const collectSubs = (obj: Record<string, unknown> | undefined, isAuto: boolean) => {
    if (!obj || typeof obj !== "object") return;
    for (const [lang, arr] of Object.entries(obj)) {
      if (lang === "live_chat" || seenSub.has(`${lang}-${isAuto}`)) continue;
      seenSub.add(`${lang}-${isAuto}`);
      const first = Array.isArray(arr) ? (arr[0] as { name?: string } | undefined) : undefined;
      subtitles.push({
        lang,
        name: first?.name
          ? `${first.name}${isAuto ? " (Auto)" : ""}`
          : `${lang}${isAuto ? " (Auto)" : ""}`,
        isAuto,
      });
    }
  };
  collectSubs(info.subtitles, false);
  collectSubs(info.automatic_captions, true);

  return {
    sourceUrl: extractedUrl,
    platform,
    title,
    description,
    cover,
    uploader,
    durationText,
    muxed,
    videos,
    audios,
    images: Array.from(imageSet.values()),
    subtitles,
    extractor: "yt-dlp",
  };
}

function snapSnapshot(j: InternalSnapJob): SnapJobState {
  return {
    id: j.id,
    status: j.status,
    progress: j.progress,
    message: j.message,
    filePath: j.filePath,
    filename: j.filename,
    fileSizeBytes: j.fileSizeBytes,
    error: j.error,
    createdAt: j.createdAt,
  };
}

function notifySnapJob(j: InternalSnapJob) {
  const s = snapSnapshot(j);
  for (const fn of j.listeners) {
    try {
      fn(s);
    } catch {
      // ignore
    }
  }
}

export function startSnapDownloadJob(params: {
  url: string;
  category: "muxed" | "video" | "audio";
  formatId?: string;
  height?: number;
  convertMp3?: boolean;
  title?: string;
}): SnapJobState {
  ensureDir();
  cleanupExpired();

  const id = crypto.randomUUID();
  const jobDir = path.join(SNAPWC_DIR, id);
  fs.mkdirSync(jobDir, { recursive: true });

  const safeTitle = sanitizeFilename(params.title || "media", "media");
  const outTemplate = path.join(jobDir, `${safeTitle}.%(ext)s`);

  const job: InternalSnapJob = {
    id,
    status: "running",
    progress: 2,
    message: "Starting download...",
    filePath: null,
    filename: null,
    fileSizeBytes: null,
    error: null,
    createdAt: Date.now(),
    proc: null,
    listeners: new Set(),
  };
  getSnapJobMap().set(id, job);

  const { cmd, prefixArgs } = resolveYtDlpCommand();
  const ffmpegPath = resolveFfmpegPath();
  const args: string[] = [
    ...prefixArgs,
    "--no-playlist",
    "--newline",
    "--no-warnings",
    "-o",
    outTemplate,
  ];
  if (ffmpegPath) args.push("--ffmpeg-location", ffmpegPath);

  if (params.category === "audio" && params.convertMp3) {
    args.push("-f", "bestaudio/best", "-x", "--audio-format", "mp3", "--audio-quality", "0");
  } else if (params.category === "audio") {
    args.push("-f", params.formatId ? `${params.formatId}/bestaudio/best` : "bestaudio/best");
  } else if (params.category === "video") {
    const h = params.height || 1080;
    const expr = params.formatId
      ? `${params.formatId}+bestaudio[ext=m4a]/${params.formatId}+bestaudio/bestvideo[height<=${h}]+bestaudio/best`
      : `bestvideo[height<=${h}]+bestaudio/best`;
    args.push("-f", expr, "--merge-output-format", "mp4");
  } else {
    args.push(
      "-f",
      params.formatId && params.formatId !== "best" ? `${params.formatId}/best` : "best",
      "--merge-output-format",
      "mp4"
    );
  }

  args.push(params.url);

  const proc = spawn(cmd, args, { windowsHide: true });
  job.proc = proc;
  let stderrTail = "";

  const handleLine = (line: string) => {
    const t = line.trim();
    if (!t) return;
    const pct = t.match(/\[download\]\s+(\d+(?:\.\d+)?)%/);
    if (pct) {
      job.progress = Math.max(3, Math.min(92, Math.round(parseFloat(pct[1]) * 0.92)));
      job.message = `Downloading... ${Math.round(parseFloat(pct[1]))}%`;
      notifySnapJob(job);
      return;
    }
    if (t.includes("[Merger]") || t.includes("Merging formats")) {
      job.progress = 95;
      job.message = "Merging video & audio with FFmpeg...";
      notifySnapJob(job);
      return;
    }
    if (t.includes("[ExtractAudio]")) {
      job.progress = 94;
      job.message = "Converting audio to MP3...";
      notifySnapJob(job);
    }
  };

  let buf = "";
  proc.stdout.on("data", (d) => {
    buf += d.toString("utf-8");
    const lines = buf.split(/\r?\n/);
    buf = lines.pop() || "";
    lines.forEach(handleLine);
  });
  proc.stderr.on("data", (d) => {
    const s = d.toString("utf-8");
    stderrTail = (stderrTail + s).slice(-1500);
    s.split(/\r?\n/).forEach(handleLine);
  });

  proc.on("close", (code) => {
    job.proc = null;
    if (job.status === "cancelled") {
      fs.rmSync(jobDir, { recursive: true, force: true });
      notifySnapJob(job);
      return;
    }
    if (code !== 0) {
      job.status = "error";
      job.error =
        stderrTail
          .split("\n")
          .filter((l) => l.includes("ERROR:"))
          .pop()
          ?.replace(/^ERROR:\s*/, "") || `Download failed (code ${code})`;
      fs.rmSync(jobDir, { recursive: true, force: true });
      notifySnapJob(job);
      return;
    }
    try {
      const files = fs
        .readdirSync(jobDir)
        .filter((f) => !f.endsWith(".part") && !f.endsWith(".ytdl"))
        .map((f) => ({ name: f, fp: path.join(jobDir, f), size: fs.statSync(path.join(jobDir, f)).size }))
        .sort((a, b) => b.size - a.size);
      if (!files.length) throw new Error("No output file generated.");
      job.status = "done";
      job.progress = 100;
      job.filePath = files[0].fp;
      job.filename = files[0].name;
      job.fileSizeBytes = files[0].size;
      job.message = "Ready to save!";
      notifySnapJob(job);
    } catch (err) {
      job.status = "error";
      job.error = err instanceof Error ? err.message : "Failed to save file";
      notifySnapJob(job);
    }
  });

  proc.on("error", (err) => {
    job.proc = null;
    job.status = "error";
    job.error = err.message;
    notifySnapJob(job);
  });

  return snapSnapshot(job);
}

export function getSnapJob(id: string): SnapJobState | null {
  const j = getSnapJobMap().get(id);
  return j ? snapSnapshot(j) : null;
}

export function subscribeSnapJob(
  id: string,
  cb: (s: SnapJobState) => void
): (() => void) | null {
  const j = getSnapJobMap().get(id);
  if (!j) return null;
  j.listeners.add(cb);
  cb(snapSnapshot(j));
  return () => {
    j.listeners.delete(cb);
  };
}

export function cancelSnapJob(id: string): boolean {
  const j = getSnapJobMap().get(id);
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
  notifySnapJob(j);
  return true;
}

export async function downloadUniversalSubtitle(params: {
  url: string;
  lang: string;
  format: "srt" | "vtt";
  isAuto?: boolean;
  title?: string;
}): Promise<{ content: Buffer; filename: string; mime: string }> {
  ensureDir();
  const tempDir = path.join(SNAPWC_DIR, `sub-${crypto.randomUUID()}`);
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
    args.push(params.url);

    await new Promise<void>((resolve, reject) => {
      const child = spawn(cmd, args, { windowsHide: true });
      let errOut = "";
      child.stderr.on("data", (d) => (errOut += d.toString("utf-8")));
      child.on("close", (code) => {
        if (code === 0) resolve();
        else reject(new Error(errOut || "Subtitle download failed"));
      });
      child.on("error", reject);
    });

    const subFile = fs
      .readdirSync(tempDir)
      .find((f) => f.endsWith(`.${params.format}`) || f.endsWith(".vtt") || f.endsWith(".srt"));
    if (!subFile) throw new Error("Subtitle not available for this language.");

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
