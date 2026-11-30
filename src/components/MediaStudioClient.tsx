"use client";

import { useState, useRef } from "react";
import JSZip from "jszip";
import {
  Sliders,
  Film,
  Image as ImageIcon,
  Upload,
  Download,
  Loader2,
  Check,
  AlertTriangle,
  Trash2,
  Scissors,
  Sparkles,
  VolumeX,
  Music,
} from "lucide-react";
import { formatBytes, getCookieClient, sanitizeFilename } from "@/lib/utils";

type StudioTab = "squoosh" | "ffmpeg";

interface OptimizedItem {
  id: string;
  file: File;
  name: string;
  origSize: number;
  origUrl: string;
  outBlob: Blob | null;
  outUrl: string | null;
  outSize: number | null;
  outExt: string | null;
  outWidth: number | null;
  outHeight: number | null;
  processing: boolean;
  error: string | null;
}

async function ensureCsrfToken(): Promise<string> {
  let token = getCookieClient("csrf-token");
  if (!token) {
    await fetch("/", { method: "HEAD", cache: "no-store" });
    token = getCookieClient("csrf-token");
  }
  return token || "";
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function MediaStudioClient() {
  const [activeTab, setActiveTab] = useState<StudioTab>("squoosh");

  // --- SQUOOSH IMAGE OPTIMIZER ---
  const [imgItems, setImgItems] = useState<OptimizedItem[]>([]);
  const [activeImgId, setActiveImgId] = useState<string | null>(null);
  const [splitPos, setSplitPos] = useState(50);
  const [imgFormat, setImgFormat] = useState<"webp" | "avif" | "jpeg" | "png">("webp");
  const [imgQuality, setImgQuality] = useState(80);
  const [imgWidth, setImgWidth] = useState("");
  const [imgHeight, setImgHeight] = useState("");
  const [imgRotate, setImgRotate] = useState(0);
  const [imgLossless, setImgLossless] = useState(false);
  const [imgGrayscale, setImgGrayscale] = useState(false);
  const [imgStripMeta, setImgStripMeta] = useState(true);
  const [squooshBusy, setSquooshBusy] = useState(false);
  const imgFileRef = useRef<HTMLInputElement>(null);

  // --- FFMPEG CONVERTER ---
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [mediaPreviewUrl, setMediaPreviewUrl] = useState<string | null>(null);
  const [targetFormat, setTargetFormat] = useState<"mp4" | "webm" | "gif" | "mp3" | "m4a" | "wav" | "flac">("mp4");
  const [crf, setCrf] = useState(23);
  const [scaleHeight, setScaleHeight] = useState(0);
  const [audioBitrate, setAudioBitrate] = useState("192k");
  const [gifFps, setGifFps] = useState(12);
  const [gifWidth, setGifWidth] = useState(480);
  const [muteAudio, setMuteAudio] = useState(false);
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [convBusy, setConvBusy] = useState(false);
  const [convResult, setConvResult] = useState<{
    blob: Blob;
    url: string;
    mime: string;
    ext: string;
    origBytes: number;
    outBytes: number;
  } | null>(null);

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeImg = imgItems.find((i) => i.id === activeImgId) || imgItems[0] || null;

  const optimizeOne = async (item: OptimizedItem): Promise<OptimizedItem> => {
    const csrf = await ensureCsrfToken();
    const form = new FormData();
    form.append("file", item.file);
    form.append("format", imgFormat);
    form.append("quality", String(imgQuality));
    if (imgWidth.trim()) form.append("width", imgWidth.trim());
    if (imgHeight.trim()) form.append("height", imgHeight.trim());
    form.append("rotate", String(imgRotate));
    form.append("lossless", String(imgLossless));
    form.append("grayscale", String(imgGrayscale));
    form.append("stripMetadata", String(imgStripMeta));

    const res = await fetch("/api/media/optimize-image", {
      method: "POST",
      headers: { "X-CSRF-Token": csrf },
      body: form,
    });

    if (!res.ok) {
      const txt = await res.text();
      throw new Error(txt || `HTTP ${res.status}`);
    }

    const mime = res.headers.get("X-Output-Mime") || `image/${imgFormat}`;
    const ext = res.headers.get("X-Output-Ext") || imgFormat;
    const outW = Number(res.headers.get("X-Output-Width") || 0) || null;
    const outH = Number(res.headers.get("X-Output-Height") || 0) || null;
    const buf = await res.arrayBuffer();
    const blob = new Blob([buf], { type: mime });
    const outUrl = URL.createObjectURL(blob);

    return {
      ...item,
      outBlob: blob,
      outUrl,
      outSize: blob.size,
      outExt: ext,
      outWidth: outW,
      outHeight: outH,
      processing: false,
      error: null,
    };
  };

  const handleAddImages = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setErrorMsg(null);
    setStatusMsg(null);
    const added: OptimizedItem[] = Array.from(files).map((file) => ({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      file,
      name: file.name,
      origSize: file.size,
      origUrl: URL.createObjectURL(file),
      outBlob: null,
      outUrl: null,
      outSize: null,
      outExt: null,
      outWidth: null,
      outHeight: null,
      processing: true,
      error: null,
    }));

    setImgItems((prev) => [...prev, ...added]);
    if (!activeImgId && added[0]) setActiveImgId(added[0].id);

    setSquooshBusy(true);
    try {
      for (const item of added) {
        try {
          const updated = await optimizeOne(item);
          setImgItems((prev) => prev.map((x) => (x.id === item.id ? updated : x)));
        } catch (err) {
          setImgItems((prev) =>
            prev.map((x) =>
              x.id === item.id
                ? { ...x, processing: false, error: err instanceof Error ? err.message : "Failed" }
                : x
            )
          );
        }
      }
      setStatusMsg(`บีบอัดรูปภาพเรียบร้อย ${added.length} ไฟล์`);
    } finally {
      setSquooshBusy(false);
    }
  };

  const handleReoptimizeAll = async () => {
    if (imgItems.length === 0) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setSquooshBusy(true);
    try {
      for (const item of imgItems) {
        setImgItems((prev) =>
          prev.map((x) => (x.id === item.id ? { ...x, processing: true, error: null } : x))
        );
        try {
          const updated = await optimizeOne(item);
          setImgItems((prev) => prev.map((x) => (x.id === item.id ? updated : x)));
        } catch (err) {
          setImgItems((prev) =>
            prev.map((x) =>
              x.id === item.id
                ? { ...x, processing: false, error: err instanceof Error ? err.message : "Failed" }
                : x
            )
          );
        }
      }
      setStatusMsg(`ประมวลผลใหม่ครบทั้ง ${imgItems.length} ไฟล์แล้ว`);
    } finally {
      setSquooshBusy(false);
    }
  };

  const handleDownloadImagesZip = async () => {
    const done = imgItems.filter((i) => i.outBlob && i.outExt);
    if (done.length === 0) return;
    const zip = new JSZip();
    for (const item of done) {
      const base = sanitizeFilename(item.name.replace(/\.[^.]+$/, ""), "image");
      zip.file(`${base}.${item.outExt}`, item.outBlob!);
    }
    const zipBlob = await zip.generateAsync({ type: "blob" });
    triggerDownload(zipBlob, `squoosh-batch-${done.length}.zip`);
  };

  // --- FFMPEG CONVERT ---
  const handleSelectMediaFile = (file: File | null) => {
    if (!file) return;
    setMediaFile(file);
    setMediaPreviewUrl(URL.createObjectURL(file));
    setConvResult(null);
    setErrorMsg(null);
    setStatusMsg(null);
  };

  const handleRunConvert = async () => {
    if (!mediaFile) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setConvResult(null);
    setConvBusy(true);
    try {
      const csrf = await ensureCsrfToken();
      const form = new FormData();
      form.append("file", mediaFile);
      form.append("format", targetFormat);
      form.append("crf", String(crf));
      form.append("scaleHeight", String(scaleHeight));
      form.append("audioBitrate", audioBitrate);
      form.append("gifFps", String(gifFps));
      form.append("gifWidth", String(gifWidth));
      form.append("mute", String(muteAudio));
      if (startTime.trim()) form.append("startTime", startTime.trim());
      if (endTime.trim()) form.append("endTime", endTime.trim());

      const res = await fetch("/api/media/convert", {
        method: "POST",
        headers: { "X-CSRF-Token": csrf },
        body: form,
      });

      if (!res.ok) {
        let errTxt = `Conversion failed (HTTP ${res.status})`;
        try {
          const j = await res.json();
          if (j.error) errTxt = j.error;
        } catch {
          // ignore
        }
        throw new Error(errTxt);
      }

      const mime = res.headers.get("X-Output-Mime") || "application/octet-stream";
      const ext = res.headers.get("X-Output-Ext") || targetFormat;
      const origBytes = Number(res.headers.get("X-Original-Bytes") || mediaFile.size);
      const buf = await res.arrayBuffer();
      const blob = new Blob([buf], { type: mime });
      const url = URL.createObjectURL(blob);

      setConvResult({
        blob,
        url,
        mime,
        ext,
        origBytes,
        outBytes: blob.size,
      });
      setStatusMsg(
        `แปลงไฟล์เป็น .${ext.toUpperCase()} สำเร็จ! (${formatBytes(origBytes)} → ${formatBytes(blob.size)})`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "แปลงไฟล์ไม่สำเร็จ");
    } finally {
      setConvBusy(false);
    }
  };

  const isVideoOutput = targetFormat === "mp4" || targetFormat === "webm";
  const isAudioOutput = ["mp3", "m4a", "wav", "flac"].includes(targetFormat);

  return (
    <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-8 max-w-6xl">
      {/* Banner */}
      <div className="mb-8 border-4 border-black bg-gradient-to-r from-indigo-600 to-violet-600 text-white p-6 shadow-[6px_6px_0px_0px_rgba(0,0,0,1)]">
        <div className="inline-flex items-center gap-2 px-2.5 py-0.5 bg-black text-yellow-300 font-mono text-xs font-bold uppercase mb-2 rounded">
          <Sliders className="w-3.5 h-3.5" /> Sharp + Local FFmpeg Engine
        </div>
        <h1 className="text-2xl sm:text-3xl font-black font-mono tracking-tight">
          Media Studio — Squoosh Image Optimizer &amp; FFmpeg Converter
        </h1>
        <p className="text-sm sm:text-base text-indigo-100 mt-1">
          บีบอัด/แปลงรูป WebP · AVIF · MozJPEG พร้อมสไลเดอร์เทียบภาพสด + แปลง/ตัดคลิปวิดีโอ เสียง และทำ GIF คุณภาพสูงบนเครื่องตัวเอง
        </p>
      </div>

      {/* Mode Switch */}
      <div className="grid grid-cols-2 border-4 border-black bg-white shadow-[6px_6px_0px_0px_rgba(0,0,0,1)] mb-6 font-mono text-xs sm:text-sm font-black">
        <button
          type="button"
          onClick={() => {
            setActiveTab("squoosh");
            setErrorMsg(null);
            setStatusMsg(null);
          }}
          className={`py-4 px-3 flex items-center justify-center gap-2 transition-colors ${
            activeTab === "squoosh"
              ? "bg-indigo-100 text-indigo-950"
              : "bg-white text-gray-600 hover:bg-gray-50"
          }`}
        >
          <ImageIcon className="w-4 h-4" />
          <span>Squoosh Image Optimizer (WebP / AVIF / JPG / PNG)</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setActiveTab("ffmpeg");
            setErrorMsg(null);
            setStatusMsg(null);
          }}
          className={`py-4 px-3 flex items-center justify-center gap-2 border-l-4 border-black transition-colors ${
            activeTab === "ffmpeg"
              ? "bg-violet-100 text-violet-950"
              : "bg-white text-gray-600 hover:bg-gray-50"
          }`}
        >
          <Film className="w-4 h-4" />
          <span>FFmpeg Converter (MP4 · WebM · GIF · MP3 · WAV · Trim)</span>
        </button>
      </div>

      {/* TAB 1: SQUOOSH */}
      {activeTab === "squoosh" && (
        <div className="space-y-6">
          {/* Controls Panel */}
          <div className="border-4 border-black bg-white p-5 shadow-[6px_6px_0px_0px_rgba(0,0,0,1)] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => imgFileRef.current?.click()}
                  className="px-4 py-2 font-mono text-xs font-black border-2 border-black bg-indigo-500 text-white hover:bg-indigo-600 shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] inline-flex items-center gap-2"
                >
                  <Upload className="w-4 h-4" /> อัปโหลดรูป (เลือกหลายรูปได้)
                </button>
                <input
                  ref={imgFileRef}
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={(e) => {
                    handleAddImages(e.target.files);
                    e.target.value = "";
                  }}
                  className="hidden"
                />
                {imgItems.length > 0 && (
                  <button
                    type="button"
                    onClick={handleReoptimizeAll}
                    disabled={squooshBusy}
                    className="px-4 py-2 font-mono text-xs font-bold border-2 border-black bg-yellow-200 hover:bg-yellow-300 shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] inline-flex items-center gap-1.5"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {squooshBusy ? "กำลังประมวลผล..." : "อัปเดตค่าบีบอัดทั้งหมด"}
                  </button>
                )}
              </div>
              {imgItems.some((i) => i.outBlob) && (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadImagesZip}
                    className="px-4 py-2 font-mono text-xs font-black border-2 border-black bg-green-500 text-white hover:bg-green-600 shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] inline-flex items-center gap-1.5"
                  >
                    <Download className="w-4 h-4" /> โหลดทั้งหมดเป็น ZIP
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setImgItems([]);
                      setActiveImgId(null);
                    }}
                    className="px-3 py-2 font-mono text-xs font-bold border-2 border-red-600 text-red-700 hover:bg-red-50"
                  >
                    ล้าง
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 pt-2 border-t-2 border-gray-200 font-mono text-xs">
              <div>
                <label className="block font-bold mb-1">รูปแบบไฟล์</label>
                <select
                  value={imgFormat}
                  onChange={(e) =>
                    setImgFormat(e.target.value as "webp" | "avif" | "jpeg" | "png")
                  }
                  className="w-full h-9 px-2 border-2 border-black bg-white"
                >
                  <option value="webp">WebP (เล็ก + คม)</option>
                  <option value="avif">AVIF (เล็กสุดยุคใหม่)</option>
                  <option value="jpeg">MozJPEG (.jpg)</option>
                  <option value="png">PNG (Palette/Lossless)</option>
                </select>
              </div>
              <div>
                <label className="block font-bold mb-1">คุณภาพ ({imgQuality}%)</label>
                <input
                  type="range"
                  min={10}
                  max={100}
                  value={imgQuality}
                  onChange={(e) => setImgQuality(Number(e.target.value))}
                  className="w-full mt-2 accent-indigo-600"
                />
              </div>
              <div>
                <label className="block font-bold mb-1">กว้างสูงสุด (px)</label>
                <input
                  type="number"
                  value={imgWidth}
                  onChange={(e) => setImgWidth(e.target.value)}
                  placeholder="เดิม"
                  className="w-full h-9 px-2 border-2 border-black"
                />
              </div>
              <div>
                <label className="block font-bold mb-1">สูงสูงสุด (px)</label>
                <input
                  type="number"
                  value={imgHeight}
                  onChange={(e) => setImgHeight(e.target.value)}
                  placeholder="เดิม"
                  className="w-full h-9 px-2 border-2 border-black"
                />
              </div>
              <div>
                <label className="block font-bold mb-1">หมุนภาพ</label>
                <select
                  value={imgRotate}
                  onChange={(e) => setImgRotate(Number(e.target.value))}
                  className="w-full h-9 px-2 border-2 border-black bg-white"
                >
                  <option value={0}>0°</option>
                  <option value={90}>90°</option>
                  <option value={180}>180°</option>
                  <option value={270}>270°</option>
                </select>
              </div>
              <div className="flex flex-col justify-center gap-1.5">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={imgLossless}
                    onChange={(e) => setImgLossless(e.target.checked)}
                    className="accent-indigo-600"
                  />
                  <span>Lossless</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={imgGrayscale}
                    onChange={(e) => setImgGrayscale(e.target.checked)}
                    className="accent-indigo-600"
                  />
                  <span>ขาว-ดำ</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={imgStripMeta}
                    onChange={(e) => setImgStripMeta(e.target.checked)}
                    className="accent-indigo-600"
                  />
                  <span>ลบ EXIF</span>
                </label>
              </div>
            </div>
          </div>

          {/* Interactive Before / After Comparison */}
          {activeImg && (
            <div className="border-4 border-black bg-white p-5 shadow-[6px_6px_0px_0px_rgba(0,0,0,1)] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs">
                <div className="font-black text-sm truncate max-w-md">{activeImg.name}</div>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="px-2 py-1 bg-gray-100 border border-black">
                    Original: <strong>{formatBytes(activeImg.origSize)}</strong>
                  </span>
                  {activeImg.outSize !== null && (
                    <>
                      <span className="px-2 py-1 bg-indigo-100 border border-black">
                        Compressed ({activeImg.outExt?.toUpperCase()}):{" "}
                        <strong>{formatBytes(activeImg.outSize)}</strong>
                        {activeImg.outWidth ? ` · ${activeImg.outWidth}×${activeImg.outHeight}` : ""}
                      </span>
                      <span className="px-2 py-1 bg-green-200 border border-black font-black text-green-950">
                        {Math.round(((activeImg.origSize - activeImg.outSize) / activeImg.origSize) * 100) >= 0
                          ? `ลดลง ${Math.round(((activeImg.origSize - activeImg.outSize) / activeImg.origSize) * 100)}%`
                          : `+${Math.abs(Math.round(((activeImg.origSize - activeImg.outSize) / activeImg.origSize) * 100))}%`}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const base = sanitizeFilename(
                            activeImg.name.replace(/\.[^.]+$/, ""),
                            "optimized"
                          );
                          triggerDownload(activeImg.outBlob!, `${base}.${activeImg.outExt}`);
                        }}
                        className="px-3 py-1 bg-indigo-600 text-white font-bold border-2 border-black hover:bg-indigo-700 inline-flex items-center gap-1"
                      >
                        <Download className="w-3.5 h-3.5" /> โหลดภาพนี้
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Split View Canvas */}
              <div className="relative w-full h-[380px] sm:h-[460px] border-2 border-black overflow-hidden select-none bg-[repeating-conic-gradient(#e5e7eb_0%_25%,white_0%_50%)] bg-[length:20px_20px]">
                {/* After (right side full layer) */}
                {activeImg.outUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={activeImg.outUrl}
                    alt="Compressed"
                    className="absolute inset-0 w-full h-full object-contain pointer-events-none"
                  />
                )}
                {/* Before (left side clipped) */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={activeImg.origUrl}
                  alt="Original"
                  style={{ clipPath: `inset(0 ${100 - splitPos}% 0 0)` }}
                  className="absolute inset-0 w-full h-full object-contain pointer-events-none"
                />
                {/* Divider Line */}
                <div
                  style={{ left: `${splitPos}%` }}
                  className="absolute top-0 bottom-0 w-1 bg-black shadow-[0_0_0_2px_white] pointer-events-none"
                />
                <span className="absolute top-2 left-2 px-2 py-0.5 bg-black/80 text-white font-mono text-[10px] font-bold">
                  BEFORE (ต้นฉบับ)
                </span>
                <span className="absolute top-2 right-2 px-2 py-0.5 bg-indigo-600 text-white font-mono text-[10px] font-bold">
                  AFTER ({activeImg.outExt?.toUpperCase() || "..."})
                </span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={splitPos}
                  onChange={(e) => setSplitPos(Number(e.target.value))}
                  aria-label="Comparison slider"
                  className="absolute inset-0 w-full h-full opacity-0 cursor-ew-resize"
                />
              </div>

              {/* Queue Thumbnails */}
              {imgItems.length > 1 && (
                <div className="flex gap-2 overflow-x-auto pt-1 pb-1">
                  {imgItems.map((it) => (
                    <div
                      key={it.id}
                      onClick={() => setActiveImgId(it.id)}
                      className={`shrink-0 w-36 p-2 border-2 cursor-pointer font-mono text-[11px] ${
                        it.id === activeImg.id
                          ? "border-indigo-600 bg-indigo-50"
                          : "border-black bg-white hover:bg-gray-50"
                      }`}
                    >
                      <div className="truncate font-bold">{it.name}</div>
                      <div className="text-gray-500">
                        {formatBytes(it.origSize)} → {it.outSize ? formatBytes(it.outSize) : "..."}
                      </div>
                      <div className="flex justify-end mt-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setImgItems((prev) => prev.filter((x) => x.id !== it.id));
                          }}
                          className="text-red-600 hover:underline"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: FFMPEG CONVERTER */}
      {activeTab === "ffmpeg" && (
        <div className="border-4 border-black bg-white p-5 sm:p-6 shadow-[6px_6px_0px_0px_rgba(0,0,0,1)] space-y-5">
          <div>
            <h2 className="text-lg font-black font-mono">
              Local FFmpeg Converter (Video · Audio · High-Quality GIF · Trim)
            </h2>
            <p className="text-xs text-gray-600">
              รองรับ MP4, MKV, MOV, WebM, AVI, MP3, WAV, M4A, FLAC — ประมวลผลด้วย FFmpeg บนเครื่องคุณโดยตรง
            </p>
          </div>

          <input
            type="file"
            accept="video/*,audio/*,.mkv,.avi,.mov,.flv,.webm,.mp4,.mp3,.wav,.flac,.m4a,.ogg"
            onChange={(e) => handleSelectMediaFile(e.target.files?.[0] || null)}
            className="block w-full text-sm font-mono file:mr-4 file:py-2 file:px-4 file:border-2 file:border-black file:font-bold file:bg-violet-100 hover:file:bg-violet-200"
          />

          {mediaFile && (
            <div className="space-y-5 pt-2 border-t-2 border-gray-200">
              <div className="p-3 bg-gray-50 border-2 border-black font-mono text-xs flex flex-wrap justify-between gap-2">
                <span>
                  ไฟล์ต้นฉบับ: <strong>{mediaFile.name}</strong> ({formatBytes(mediaFile.size)})
                </span>
                <span className="text-gray-500">{mediaFile.type || "media"}</span>
              </div>

              {mediaPreviewUrl && mediaFile.type.startsWith("video/") && (
                <video
                  src={mediaPreviewUrl}
                  controls
                  className="w-full max-h-72 bg-black border-2 border-black"
                />
              )}
              {mediaPreviewUrl && mediaFile.type.startsWith("audio/") && (
                <audio src={mediaPreviewUrl} controls className="w-full" />
              )}

              {/* Format & Options */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 font-mono text-xs">
                <div>
                  <label className="block font-bold mb-1">แปลงเป็นไฟล์</label>
                  <select
                    value={targetFormat}
                    onChange={(e) =>
                      setTargetFormat(
                        e.target.value as "mp4" | "webm" | "gif" | "mp3" | "m4a" | "wav" | "flac"
                      )
                    }
                    className="w-full h-10 px-2 border-2 border-black bg-white font-bold"
                  >
                    <option value="mp4">MP4 (H.264 + AAC มาตรฐาน)</option>
                    <option value="webm">WebM (VP9 + Opus สำหรับเว็บ)</option>
                    <option value="gif">GIF ภาพเคลื่อนไหว (2-Pass Palette)</option>
                    <option value="mp3">MP3 (ดูด/แปลงเป็นเสียง)</option>
                    <option value="m4a">M4A (AAC Audio)</option>
                    <option value="wav">WAV (เสียงไม่บีบอัด)</option>
                    <option value="flac">FLAC (Lossless Audio)</option>
                  </select>
                </div>

                {isVideoOutput && (
                  <>
                    <div>
                      <label className="block font-bold mb-1">ความคมชัด (CRF {crf})</label>
                      <select
                        value={crf}
                        onChange={(e) => setCrf(Number(e.target.value))}
                        className="w-full h-10 px-2 border-2 border-black bg-white"
                      >
                        <option value={18}>18 — คมชัดสูงมาก (ไฟล์ใหญ่)</option>
                        <option value={23}>23 — สมดุล (แนะนำ)</option>
                        <option value={28}>28 — บีบอัดส่งไลน์/ดิสคอร์ด</option>
                        <option value={32}>32 — เล็กพิเศษ</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-bold mb-1">ขนาดความละเอียด</label>
                      <select
                        value={scaleHeight}
                        onChange={(e) => setScaleHeight(Number(e.target.value))}
                        className="w-full h-10 px-2 border-2 border-black bg-white"
                      >
                        <option value={0}>คงขนาดต้นฉบับ</option>
                        <option value={1080}>1080p Full HD</option>
                        <option value={720}>720p HD</option>
                        <option value={480}>480p (ไฟล์เล็ก)</option>
                      </select>
                    </div>
                    <div className="flex items-end pb-2">
                      <label className="inline-flex items-center gap-2 cursor-pointer font-bold">
                        <input
                          type="checkbox"
                          checked={muteAudio}
                          onChange={(e) => setMuteAudio(e.target.checked)}
                          className="w-4 h-4 accent-violet-600"
                        />
                        <VolumeX className="w-4 h-4" />
                        <span>ตัดเสียงออก (Mute)</span>
                      </label>
                    </div>
                  </>
                )}

                {targetFormat === "gif" && (
                  <>
                    <div>
                      <label className="block font-bold mb-1">FPS ({gifFps} เฟรม/วิ)</label>
                      <select
                        value={gifFps}
                        onChange={(e) => setGifFps(Number(e.target.value))}
                        className="w-full h-10 px-2 border-2 border-black bg-white"
                      >
                        <option value={8}>8 FPS (ไฟล์เล็ก)</option>
                        <option value={12}>12 FPS (แนะนำ)</option>
                        <option value={15}>15 FPS (ลื่น)</option>
                        <option value={20}>20 FPS (ลื่นมาก)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-bold mb-1">ความกว้าง GIF (px)</label>
                      <select
                        value={gifWidth}
                        onChange={(e) => setGifWidth(Number(e.target.value))}
                        className="w-full h-10 px-2 border-2 border-black bg-white"
                      >
                        <option value={320}>320 px</option>
                        <option value={480}>480 px (แนะนำ)</option>
                        <option value={640}>640 px</option>
                        <option value={800}>800 px</option>
                      </select>
                    </div>
                  </>
                )}

                {isAudioOutput && (
                  <div>
                    <label className="block font-bold mb-1">
                      <Music className="w-3.5 h-3.5 inline mr-1" /> Bitrate เสียง
                    </label>
                    <select
                      value={audioBitrate}
                      onChange={(e) => setAudioBitrate(e.target.value)}
                      className="w-full h-10 px-2 border-2 border-black bg-white"
                    >
                      <option value="128k">128 kbps</option>
                      <option value="192k">192 kbps (แนะนำ)</option>
                      <option value="256k">256 kbps</option>
                      <option value="320k">320 kbps (สูงสุด)</option>
                    </select>
                  </div>
                )}
              </div>

              {/* Trim Bar */}
              <div className="p-3 bg-violet-50 border-2 border-black font-mono text-xs flex flex-wrap items-center gap-4">
                <span className="font-black inline-flex items-center gap-1.5">
                  <Scissors className="w-4 h-4 text-violet-700" /> ตัดช่วงเวลา (ไม่บังคับ):
                </span>
                <div className="flex items-center gap-2">
                  <label>เริ่ม (Start):</label>
                  <input
                    type="text"
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    placeholder="เช่น 00:00:05 หรือ 5"
                    className="w-36 h-8 px-2 border-2 border-black bg-white"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <label>จบ (End):</label>
                  <input
                    type="text"
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    placeholder="เช่น 00:00:20 หรือ 20"
                    className="w-36 h-8 px-2 border-2 border-black bg-white"
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={handleRunConvert}
                disabled={convBusy}
                className="px-6 py-3 font-mono text-sm font-black border-4 border-black bg-violet-600 text-white hover:bg-violet-700 disabled:bg-gray-300 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] inline-flex items-center gap-2"
              >
                {convBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Film className="w-4 h-4" />}
                {convBusy ? "กำลังแปลงไฟล์ด้วย FFmpeg..." : `แปลงไฟล์เป็น .${targetFormat.toUpperCase()}`}
              </button>

              {/* Result Box */}
              {convResult && (
                <div className="p-4 border-4 border-black bg-green-50 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs">
                    <div className="font-bold">
                      ผลลัพธ์ (.{convResult.ext.toUpperCase()}):{" "}
                      {formatBytes(convResult.origBytes)} →{" "}
                      <strong>{formatBytes(convResult.outBytes)}</strong>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const base = sanitizeFilename(
                          mediaFile.name.replace(/\.[^.]+$/, ""),
                          "converted"
                        );
                        triggerDownload(convResult.blob, `${base}.${convResult.ext}`);
                      }}
                      className="px-4 py-2 font-mono text-xs font-black border-2 border-black bg-green-600 text-white hover:bg-green-700 shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] inline-flex items-center gap-1.5"
                    >
                      <Download className="w-4 h-4" /> ดาวน์โหลดไฟล์ผลลัพธ์
                    </button>
                  </div>
                  {convResult.mime.startsWith("video/") && (
                    <video src={convResult.url} controls className="w-full max-h-72 bg-black border-2 border-black" />
                  )}
                  {convResult.mime.startsWith("audio/") && (
                    <audio src={convResult.url} controls className="w-full" />
                  )}
                  {convResult.mime === "image/gif" && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={convResult.url} alt="Converted GIF" className="max-h-72 border-2 border-black mx-auto" />
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Status / Error */}
      {statusMsg && (
        <div className="mt-5 p-3 border-2 border-green-700 bg-green-50 text-green-900 font-mono text-xs sm:text-sm font-bold flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div className="mt-5 p-3 border-2 border-red-700 bg-red-50 text-red-900 font-mono text-xs sm:text-sm font-bold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
    </div>
  );
}
