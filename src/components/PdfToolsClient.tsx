"use client";

import { useState, useRef } from "react";
import { PDFDocument, degrees } from "pdf-lib";
import JSZip from "jszip";
import {
  FileStack,
  Scissors,
  RotateCw,
  RotateCcw,
  Trash2,
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  Download,
  Upload,
  Stamp,
  Minimize2,
  Image as ImageIcon,
  FileImage,
  Check,
  AlertTriangle,
  Loader2,
} from "lucide-react";
import { formatBytes, sanitizeFilename } from "@/lib/utils";

type PdfToolTab =
  | "merge"
  | "split"
  | "organize"
  | "watermark"
  | "compress"
  | "img2pdf"
  | "pdf2img";

interface MergeItem {
  id: string;
  file: File;
  name: string;
  size: number;
  pages: number;
}

interface OrganizePage {
  id: string;
  originalIndex: number; // 0-based
  rotation: number; // 0, 90, 180, 270
  thumbUrl: string;
}

interface ImageUploadItem {
  id: string;
  file: File;
  name: string;
  size: number;
  previewUrl: string;
}

interface RenderedPageImg {
  pageNum: number;
  dataUrl: string;
  blob: Blob;
}

async function getPdfJs() {
  const pdfjs = await import("pdfjs-dist");
  if (!pdfjs.GlobalWorkerOptions.workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  }
  return pdfjs;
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

function parsePageRanges(input: string, maxPage: number): number[] {
  const result: number[] = [];
  const parts = input
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  for (const part of parts) {
    if (part.includes("-")) {
      const [aStr, bStr] = part.split("-").map((s) => s.trim());
      const a = Math.max(1, parseInt(aStr, 10));
      const b = Math.min(maxPage, parseInt(bStr, 10));
      if (isFinite(a) && isFinite(b) && a <= b) {
        for (let p = a; p <= b; p++) result.push(p - 1);
      }
    } else {
      const p = parseInt(part, 10);
      if (isFinite(p) && p >= 1 && p <= maxPage) result.push(p - 1);
    }
  }
  return Array.from(new Set(result));
}

/**
 * Renders Unicode/Thai text onto an offscreen transparent PNG so pdf-lib
 * embeds Thai & emoji cleanly without WinAnsi font encoding limitations.
 */
async function renderTextOverlayPng(opts: {
  text: string;
  fontSize: number;
  color: string;
  opacity: number;
  width: number;
  height: number;
  angleDeg?: number;
  align?: "center" | "left" | "right";
}): Promise<Uint8Array> {
  const scale = 2;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(10, Math.round(opts.width * scale));
  canvas.height = Math.max(10, Math.round(opts.height * scale));
  const ctx = canvas.getContext("2d")!;
  ctx.scale(scale, scale);
  ctx.clearRect(0, 0, opts.width, opts.height);
  ctx.globalAlpha = opts.opacity;
  ctx.fillStyle = opts.color;
  ctx.font = `700 ${opts.fontSize}px "Noto Sans Thai", "Segoe UI", system-ui, sans-serif`;
  ctx.textBaseline = "middle";

  if (opts.angleDeg) {
    ctx.translate(opts.width / 2, opts.height / 2);
    ctx.rotate((opts.angleDeg * Math.PI) / 180);
    ctx.textAlign = "center";
    ctx.fillText(opts.text, 0, 0);
  } else {
    ctx.textAlign = opts.align || "center";
    const x =
      opts.align === "left" ? 12 : opts.align === "right" ? opts.width - 12 : opts.width / 2;
    ctx.fillText(opts.text, x, opts.height / 2);
  }

  const blob = await new Promise<Blob>((resolve) =>
    canvas.toBlob((b) => resolve(b!), "image/png")
  );
  return new Uint8Array(await blob.arrayBuffer());
}

export function PdfToolsClient() {
  const [activeTab, setActiveTab] = useState<PdfToolTab>("merge");
  const [busy, setBusy] = useState(false);
  const [progressMsg, setProgressMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // 1. Merge
  const [mergeItems, setMergeItems] = useState<MergeItem[]>([]);
  const mergeInputRef = useRef<HTMLInputElement>(null);

  // 2. Split
  const [splitFile, setSplitFile] = useState<File | null>(null);
  const [splitPageCount, setSplitPageCount] = useState(0);
  const [splitMode, setSplitMode] = useState<"range" | "all">("range");
  const [splitRange, setSplitRange] = useState("1-3");

  // 3. Organize
  const [orgFile, setOrgFile] = useState<File | null>(null);
  const [orgPages, setOrgPages] = useState<OrganizePage[]>([]);

  // 4. Watermark & Page Numbers
  const [wmFile, setWmFile] = useState<File | null>(null);
  const [wmPageCount, setWmPageCount] = useState(0);
  const [wmEnableText, setWmEnableText] = useState(true);
  const [wmText, setWmText] = useState("CONFIDENTIAL · เอกสารลับ");
  const [wmColor, setWmColor] = useState("#dc2626");
  const [wmOpacity, setWmOpacity] = useState(0.22);
  const [wmSize, setWmSize] = useState(44);
  const [wmEnablePageNum, setWmEnablePageNum] = useState(true);
  const [wmPageNumFormat, setWmPageNumFormat] = useState("หน้า {n} / {total}");
  const [wmPageNumPos, setWmPageNumPos] = useState<"bottom-center" | "bottom-right" | "top-right">(
    "bottom-center"
  );

  // 5. Compress
  const [compFile, setCompFile] = useState<File | null>(null);
  const [compMode, setCompMode] = useState<"lossless" | "balanced" | "compact">("balanced");
  const [compResult, setCompResult] = useState<{
    before: number;
    after: number;
    savedPct: number;
  } | null>(null);

  // 6. Images -> PDF
  const [imgItems, setImgItems] = useState<ImageUploadItem[]>([]);
  const [imgPageSize, setImgPageSize] = useState<"fit" | "a4" | "letter">("a4");
  const [imgMargin, setImgMargin] = useState(24);
  const imgInputRef = useRef<HTMLInputElement>(null);

  // 7. PDF -> Images
  const [p2iFile, setP2iFile] = useState<File | null>(null);
  const [p2iFormat, setP2iFormat] = useState<"png" | "jpeg">("png");
  const [p2iScale, setP2iScale] = useState(2);
  const [p2iOutputs, setP2iOutputs] = useState<RenderedPageImg[]>([]);

  const resetMessages = () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setProgressMsg(null);
  };

  // --- MERGE ---
  const handleAddMergeFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    resetMessages();
    setBusy(true);
    try {
      const added: MergeItem[] = [];
      for (const file of Array.from(files)) {
        const buf = await file.arrayBuffer();
        const doc = await PDFDocument.load(buf, { ignoreEncryption: true });
        added.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          file,
          name: file.name,
          size: file.size,
          pages: doc.getPageCount(),
        });
      }
      setMergeItems((prev) => [...prev, ...added]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "อ่านไฟล์ PDF ไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  };

  const moveMergeItem = (idx: number, dir: -1 | 1) => {
    setMergeItems((prev) => {
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      [copy[idx], copy[target]] = [copy[target], copy[idx]];
      return copy;
    });
  };

  const handleRunMerge = async () => {
    if (mergeItems.length < 2) {
      setErrorMsg("กรุณาเลือกไฟล์ PDF อย่างน้อย 2 ไฟล์เพื่อรวม");
      return;
    }
    resetMessages();
    setBusy(true);
    try {
      const merged = await PDFDocument.create();
      for (let i = 0; i < mergeItems.length; i++) {
        setProgressMsg(`กำลังรวมไฟล์ ${i + 1}/${mergeItems.length}: ${mergeItems[i].name}`);
        const bytes = await mergeItems[i].file.arrayBuffer();
        const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
        const copied = await merged.copyPages(src, src.getPageIndices());
        copied.forEach((p) => merged.addPage(p));
      }
      const outBytes = await merged.save({ useObjectStreams: true });
      const blob = new Blob([new Uint8Array(outBytes)], { type: "application/pdf" });
      triggerDownload(blob, `merged-${mergeItems.length}-files.pdf`);
      setStatusMsg(
        `รวมไฟล์สำเร็จ ${mergeItems.length} ไฟล์ (${merged.getPageCount()} หน้า · ${formatBytes(blob.size)})`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "รวมไฟล์ไม่สำเร็จ");
    } finally {
      setBusy(false);
      setProgressMsg(null);
    }
  };

  // --- SPLIT ---
  const handleSelectSplitFile = async (file: File | null) => {
    if (!file) return;
    resetMessages();
    try {
      const doc = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
      const count = doc.getPageCount();
      setSplitFile(file);
      setSplitPageCount(count);
      setSplitRange(`1-${Math.min(count, 3)}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "อ่านไฟล์ PDF ไม่สำเร็จ");
    }
  };

  const handleRunSplit = async () => {
    if (!splitFile) return;
    resetMessages();
    setBusy(true);
    try {
      const src = await PDFDocument.load(await splitFile.arrayBuffer(), { ignoreEncryption: true });
      const baseName = sanitizeFilename(splitFile.name.replace(/\.pdf$/i, ""), "document");

      if (splitMode === "range") {
        const indices = parsePageRanges(splitRange, src.getPageCount());
        if (indices.length === 0) {
          throw new Error("ช่วงหน้าไม่ถูกต้อง กรุณากรอกเช่น 1-3, 5");
        }
        const out = await PDFDocument.create();
        const pages = await out.copyPages(src, indices);
        pages.forEach((p) => out.addPage(p));
        const outBytes = await out.save({ useObjectStreams: true });
        const blob = new Blob([new Uint8Array(outBytes)], { type: "application/pdf" });
        triggerDownload(blob, `${baseName}-pages-${sanitizeFilename(splitRange, "extract")}.pdf`);
        setStatusMsg(`แยกหน้าสำเร็จ ${indices.length} หน้า (${formatBytes(blob.size)})`);
      } else {
        const zip = new JSZip();
        const total = src.getPageCount();
        for (let i = 0; i < total; i++) {
          setProgressMsg(`กำลังแยกหน้า ${i + 1}/${total}...`);
          const single = await PDFDocument.create();
          const [p] = await single.copyPages(src, [i]);
          single.addPage(p);
          const bytes = await single.save({ useObjectStreams: true });
          zip.file(`${baseName}-page-${String(i + 1).padStart(3, "0")}.pdf`, bytes);
        }
        const zipBlob = await zip.generateAsync({ type: "blob" });
        triggerDownload(zipBlob, `${baseName}-all-${total}-pages.zip`);
        setStatusMsg(`แยกครบทุกหน้า (${total} ไฟล์) เป็น ZIP สำเร็จ (${formatBytes(zipBlob.size)})`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "แยกหน้าไม่สำเร็จ");
    } finally {
      setBusy(false);
      setProgressMsg(null);
    }
  };

  // --- ORGANIZE / ROTATE / DELETE ---
  const handleSelectOrganizeFile = async (file: File | null) => {
    if (!file) return;
    resetMessages();
    setBusy(true);
    setOrgPages([]);
    try {
      setOrgFile(file);
      const pdfjs = await getPdfJs();
      const buf = await file.arrayBuffer();
      const pdf = await pdfjs.getDocument({ data: new Uint8Array(buf) }).promise;
      const pages: OrganizePage[] = [];
      for (let i = 1; i <= pdf.numPages; i++) {
        setProgressMsg(`กำลังสร้างตัวอย่างหน้า ${i}/${pdf.numPages}...`);
        const page = await pdf.getPage(i);
        const vp = page.getViewport({ scale: 0.45 });
        const canvas = document.createElement("canvas");
        canvas.width = vp.width;
        canvas.height = vp.height;
        const ctx = canvas.getContext("2d")!;
        await page.render({ canvasContext: ctx, viewport: vp }).promise;
        pages.push({
          id: `pg-${i}-${Date.now()}`,
          originalIndex: i - 1,
          rotation: 0,
          thumbUrl: canvas.toDataURL("image/jpeg", 0.78),
        });
      }
      setOrgPages(pages);
      setStatusMsg(`โหลดตัวอย่างครบ ${pages.length} หน้าแล้ว สามารถหมุน ย้าย หรือลบหน้าได้`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "โหลดหน้า PDF ไม่สำเร็จ");
    } finally {
      setBusy(false);
      setProgressMsg(null);
    }
  };

  const rotateOrgPage = (idx: number, delta: number) => {
    setOrgPages((prev) =>
      prev.map((p, i) => (i === idx ? { ...p, rotation: (p.rotation + delta + 360) % 360 } : p))
    );
  };

  const moveOrgPage = (idx: number, dir: -1 | 1) => {
    setOrgPages((prev) => {
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      [copy[idx], copy[target]] = [copy[target], copy[idx]];
      return copy;
    });
  };

  const handleSaveOrganized = async () => {
    if (!orgFile || orgPages.length === 0) return;
    resetMessages();
    setBusy(true);
    try {
      const src = await PDFDocument.load(await orgFile.arrayBuffer(), { ignoreEncryption: true });
      const out = await PDFDocument.create();
      for (const item of orgPages) {
        const [copied] = await out.copyPages(src, [item.originalIndex]);
        if (item.rotation !== 0) {
          const cur = copied.getRotation().angle;
          copied.setRotation(degrees((cur + item.rotation) % 360));
        }
        out.addPage(copied);
      }
      const bytes = await out.save({ useObjectStreams: true });
      const blob = new Blob([new Uint8Array(bytes)], { type: "application/pdf" });
      const base = sanitizeFilename(orgFile.name.replace(/\.pdf$/i, ""), "organized");
      triggerDownload(blob, `${base}-organized.pdf`);
      setStatusMsg(`บันทึก PDF ใหม่สำเร็จ (${orgPages.length} หน้า · ${formatBytes(blob.size)})`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "บันทึก PDF ไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  };

  // --- WATERMARK & PAGE NUMBERS ---
  const handleSelectWmFile = async (file: File | null) => {
    if (!file) return;
    resetMessages();
    try {
      const doc = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
      setWmFile(file);
      setWmPageCount(doc.getPageCount());
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "อ่านไฟล์ PDF ไม่สำเร็จ");
    }
  };

  const handleRunWatermark = async () => {
    if (!wmFile) return;
    if (!wmEnableText && !wmEnablePageNum) {
      setErrorMsg("กรุณาเลือกอย่างน้อย 1 ตัวเลือก (ลายน้ำ หรือ เลขหน้า)");
      return;
    }
    resetMessages();
    setBusy(true);
    try {
      const doc = await PDFDocument.load(await wmFile.arrayBuffer(), { ignoreEncryption: true });
      const pages = doc.getPages();
      const total = pages.length;

      let wmPngImage = null;
      if (wmEnableText && wmText.trim()) {
        const pngBytes = await renderTextOverlayPng({
          text: wmText.trim(),
          fontSize: wmSize,
          color: wmColor,
          opacity: wmOpacity,
          width: 600,
          height: 600,
          angleDeg: -35,
        });
        wmPngImage = await doc.embedPng(pngBytes);
      }

      for (let i = 0; i < total; i++) {
        setProgressMsg(`กำลังใส่ลายน้ำ/เลขหน้า ${i + 1}/${total}...`);
        const page = pages[i];
        const { width, height } = page.getSize();

        if (wmPngImage) {
          const drawSide = Math.min(width, height) * 0.85;
          page.drawImage(wmPngImage, {
            x: (width - drawSide) / 2,
            y: (height - drawSide) / 2,
            width: drawSide,
            height: drawSide,
          });
        }

        if (wmEnablePageNum) {
          const label = wmPageNumFormat
            .replace(/\{n\}/g, String(i + 1))
            .replace(/\{total\}/g, String(total));
          const align =
            wmPageNumPos === "bottom-center" ? "center" : "right";
          const numBytes = await renderTextOverlayPng({
            text: label,
            fontSize: 12,
            color: "#374151",
            opacity: 0.9,
            width: 240,
            height: 28,
            align,
          });
          const numImg = await doc.embedPng(numBytes);
          const x =
            wmPageNumPos === "bottom-center" ? (width - 240) / 2 : width - 252;
          const y = wmPageNumPos === "top-right" ? height - 36 : 12;
          page.drawImage(numImg, { x, y, width: 240, height: 28 });
        }
      }

      const bytes = await doc.save({ useObjectStreams: true });
      const blob = new Blob([new Uint8Array(bytes)], { type: "application/pdf" });
      const base = sanitizeFilename(wmFile.name.replace(/\.pdf$/i, ""), "watermarked");
      triggerDownload(blob, `${base}-stamped.pdf`);
      setStatusMsg(`ใส่ลายน้ำ/เลขหน้าสำเร็จครบ ${total} หน้า (${formatBytes(blob.size)})`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "ใส่ลายน้ำไม่สำเร็จ");
    } finally {
      setBusy(false);
      setProgressMsg(null);
    }
  };

  // --- COMPRESS ---
  const handleRunCompress = async () => {
    if (!compFile) return;
    resetMessages();
    setCompResult(null);
    setBusy(true);
    try {
      const before = compFile.size;
      const base = sanitizeFilename(compFile.name.replace(/\.pdf$/i, ""), "compressed");
      let outBytes: Uint8Array;

      if (compMode === "lossless") {
        setProgressMsg("กำลังบีบอัดโครงสร้าง PDF แบบ Lossless...");
        const doc = await PDFDocument.load(await compFile.arrayBuffer(), {
          ignoreEncryption: true,
        });
        doc.setTitle("");
        doc.setAuthor("");
        doc.setProducer("PDFtion Local");
        outBytes = await doc.save({ useObjectStreams: true, addDefaultPage: false });
      } else {
        const pdfjs = await getPdfJs();
        const srcBuf = await compFile.arrayBuffer();
        const pdf = await pdfjs.getDocument({ data: new Uint8Array(srcBuf) }).promise;
        const out = await PDFDocument.create();
        const scale = compMode === "compact" ? 1.15 : 1.55;
        const quality = compMode === "compact" ? 0.62 : 0.78;

        for (let i = 1; i <= pdf.numPages; i++) {
          setProgressMsg(`กำลังบีบอัดหน้า ${i}/${pdf.numPages}...`);
          const page = await pdf.getPage(i);
          const origVp = page.getViewport({ scale: 1 });
          const renderVp = page.getViewport({ scale });
          const canvas = document.createElement("canvas");
          canvas.width = renderVp.width;
          canvas.height = renderVp.height;
          const ctx = canvas.getContext("2d")!;
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({ canvasContext: ctx, viewport: renderVp }).promise;
          const jpgBlob = await new Promise<Blob>((r) =>
            canvas.toBlob((b) => r(b!), "image/jpeg", quality)
          );
          const jpgImg = await out.embedJpg(await jpgBlob.arrayBuffer());
          const newPage = out.addPage([origVp.width, origVp.height]);
          newPage.drawImage(jpgImg, {
            x: 0,
            y: 0,
            width: origVp.width,
            height: origVp.height,
          });
        }
        outBytes = await out.save({ useObjectStreams: true });
      }

      const blob = new Blob([new Uint8Array(outBytes)], { type: "application/pdf" });
      const after = blob.size;
      const savedPct = Math.round(((before - after) / before) * 100);
      setCompResult({ before, after, savedPct });
      triggerDownload(blob, `${base}-compressed.pdf`);
      setStatusMsg(
        `บีบอัดเสร็จสิ้น: ${formatBytes(before)} → ${formatBytes(after)} (${savedPct >= 0 ? `ลดลง ${savedPct}%` : `เพิ่มขึ้น ${Math.abs(savedPct)}% — แนะนำใช้โหมด Compact`})`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "บีบอัด PDF ไม่สำเร็จ");
    } finally {
      setBusy(false);
      setProgressMsg(null);
    }
  };

  // --- IMAGES -> PDF ---
  const handleAddImages = (files: FileList | null) => {
    if (!files) return;
    resetMessages();
    const added: ImageUploadItem[] = Array.from(files).map((file) => ({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      file,
      name: file.name,
      size: file.size,
      previewUrl: URL.createObjectURL(file),
    }));
    setImgItems((prev) => [...prev, ...added]);
  };

  const handleRunImg2Pdf = async () => {
    if (imgItems.length === 0) return;
    resetMessages();
    setBusy(true);
    try {
      const doc = await PDFDocument.create();
      for (let i = 0; i < imgItems.length; i++) {
        setProgressMsg(`กำลังแปลงรูป ${i + 1}/${imgItems.length}: ${imgItems[i].name}`);
        const item = imgItems[i];
        // Normalize any browser-decodable image (WebP/AVIF/PNG/JPG) cleanly via canvas/direct bytes
        let embedded;
        const mime = item.file.type.toLowerCase();
        if (mime === "image/jpeg" || mime === "image/jpg") {
          embedded = await doc.embedJpg(await item.file.arrayBuffer());
        } else if (mime === "image/png") {
          embedded = await doc.embedPng(await item.file.arrayBuffer());
        } else {
          // Convert WebP/GIF/AVIF via canvas to PNG
          const bmp = await createImageBitmap(item.file);
          const c = document.createElement("canvas");
          c.width = bmp.width;
          c.height = bmp.height;
          c.getContext("2d")!.drawImage(bmp, 0, 0);
          const pngBlob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), "image/png"));
          embedded = await doc.embedPng(await pngBlob.arrayBuffer());
        }

        const iw = embedded.width;
        const ih = embedded.height;

        if (imgPageSize === "fit") {
          const p = doc.addPage([iw + imgMargin * 2, ih + imgMargin * 2]);
          p.drawImage(embedded, { x: imgMargin, y: imgMargin, width: iw, height: ih });
        } else {
          const [pw, ph] = imgPageSize === "a4" ? [595.28, 841.89] : [612, 792];
          const p = doc.addPage([pw, ph]);
          const maxW = pw - imgMargin * 2;
          const maxH = ph - imgMargin * 2;
          const ratio = Math.min(maxW / iw, maxH / ih);
          const dw = iw * ratio;
          const dh = ih * ratio;
          p.drawImage(embedded, {
            x: (pw - dw) / 2,
            y: (ph - dh) / 2,
            width: dw,
            height: dh,
          });
        }
      }
      const bytes = await doc.save({ useObjectStreams: true });
      const blob = new Blob([new Uint8Array(bytes)], { type: "application/pdf" });
      triggerDownload(blob, `images-${imgItems.length}-pages.pdf`);
      setStatusMsg(`แปลงรูป ${imgItems.length} รูปเป็น PDF สำเร็จ (${formatBytes(blob.size)})`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "แปลงรูปเป็น PDF ไม่สำเร็จ");
    } finally {
      setBusy(false);
      setProgressMsg(null);
    }
  };

  // --- PDF -> IMAGES ---
  const handleRunPdf2Img = async () => {
    if (!p2iFile) return;
    resetMessages();
    setP2iOutputs([]);
    setBusy(true);
    try {
      const pdfjs = await getPdfJs();
      const buf = await p2iFile.arrayBuffer();
      const pdf = await pdfjs.getDocument({ data: new Uint8Array(buf) }).promise;
      const rendered: RenderedPageImg[] = [];
      const mime = p2iFormat === "png" ? "image/png" : "image/jpeg";

      for (let i = 1; i <= pdf.numPages; i++) {
        setProgressMsg(`กำลังเรนเดอร์หน้า ${i}/${pdf.numPages}...`);
        const page = await pdf.getPage(i);
        const vp = page.getViewport({ scale: p2iScale });
        const canvas = document.createElement("canvas");
        canvas.width = vp.width;
        canvas.height = vp.height;
        const ctx = canvas.getContext("2d")!;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport: vp }).promise;
        const blob = await new Promise<Blob>((r) => canvas.toBlob((b) => r(b!), mime, 0.92));
        rendered.push({
          pageNum: i,
          dataUrl: URL.createObjectURL(blob),
          blob,
        });
      }
      setP2iOutputs(rendered);
      setStatusMsg(`แปลง PDF เป็นรูป ${p2iFormat.toUpperCase()} ครบ ${rendered.length} หน้าแล้ว`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "แปลง PDF เป็นรูปไม่สำเร็จ");
    } finally {
      setBusy(false);
      setProgressMsg(null);
    }
  };

  const handleDownloadAllImagesZip = async () => {
    if (p2iOutputs.length === 0 || !p2iFile) return;
    const zip = new JSZip();
    const base = sanitizeFilename(p2iFile.name.replace(/\.pdf$/i, ""), "pdf-pages");
    const ext = p2iFormat === "png" ? "png" : "jpg";
    for (const item of p2iOutputs) {
      zip.file(`${base}-page-${String(item.pageNum).padStart(3, "0")}.${ext}`, item.blob);
    }
    const zipBlob = await zip.generateAsync({ type: "blob" });
    triggerDownload(zipBlob, `${base}-images.zip`);
  };

  const TABS: Array<{ id: PdfToolTab; label: string; icon: React.ReactNode }> = [
    { id: "merge", label: "Merge PDF", icon: <FileStack className="w-4 h-4" /> },
    { id: "split", label: "Split / Extract", icon: <Scissors className="w-4 h-4" /> },
    { id: "organize", label: "Rotate & Reorder", icon: <RotateCw className="w-4 h-4" /> },
    { id: "watermark", label: "Watermark & เลขหน้า", icon: <Stamp className="w-4 h-4" /> },
    { id: "compress", label: "Compress PDF", icon: <Minimize2 className="w-4 h-4" /> },
    { id: "img2pdf", label: "Images → PDF", icon: <ImageIcon className="w-4 h-4" /> },
    { id: "pdf2img", label: "PDF → Images", icon: <FileImage className="w-4 h-4" /> },
  ];

  return (
    <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-8 max-w-6xl">
      {/* Banner */}
      <div className="mb-8 border-4 border-black bg-gradient-to-r from-rose-600 to-pink-600 text-white p-6 shadow-[6px_6px_0px_0px_rgba(0,0,0,1)]">
        <div className="inline-flex items-center gap-2 px-2.5 py-0.5 bg-black text-yellow-300 font-mono text-xs font-bold uppercase mb-2 rounded">
          <FileStack className="w-3.5 h-3.5" /> iLovePDF Local · 100% In-Browser
        </div>
        <h1 className="text-2xl sm:text-3xl font-black font-mono tracking-tight">
          PDF Tools Studio (Merge · Split · Rotate · Watermark · Compress · Images)
        </h1>
        <p className="text-sm sm:text-base text-rose-100 mt-1">
          ประมวลผลไฟล์ PDF ทั้งหมดบนเบราว์เซอร์ของคุณโดยตรง ไม่จำกัดขนาดไฟล์ ไม่ต้องอัปโหลดขึ้นคลาวด์ และรองรับลายน้ำภาษาไทย 100%
        </p>
      </div>

      {/* Tool Tabs */}
      <div className="flex flex-wrap gap-2 mb-6 font-mono text-xs sm:text-sm font-bold">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              setActiveTab(t.id);
              resetMessages();
            }}
            className={`px-3.5 py-2.5 border-3 border-black inline-flex items-center gap-2 shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] transition-all ${
              activeTab === t.id
                ? "bg-rose-600 text-white translate-x-0.5 translate-y-0.5 shadow-none"
                : "bg-white text-black hover:bg-rose-50"
            }`}
          >
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {/* Main Card */}
      <div className="border-4 border-black bg-white p-5 sm:p-6 shadow-[6px_6px_0px_0px_rgba(0,0,0,1)]">
        {/* 1. MERGE */}
        {activeTab === "merge" && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-black font-mono">Merge PDF — รวมหลายไฟล์เป็นไฟล์เดียว</h2>
                <p className="text-xs text-gray-600">เพิ่มไฟล์ PDF แล้วกดลูกศรจัดลำดับก่อนรวม</p>
              </div>
              <button
                type="button"
                onClick={() => mergeInputRef.current?.click()}
                className="px-4 py-2 font-mono text-xs font-bold border-2 border-black bg-rose-100 hover:bg-rose-200 shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] inline-flex items-center gap-2"
              >
                <Upload className="w-4 h-4" /> เพิ่มไฟล์ PDF
              </button>
              <input
                ref={mergeInputRef}
                type="file"
                accept=".pdf,application/pdf"
                multiple
                onChange={(e) => {
                  handleAddMergeFiles(e.target.files);
                  e.target.value = "";
                }}
                className="hidden"
              />
            </div>

            {mergeItems.length > 0 ? (
              <div className="space-y-2">
                {mergeItems.map((item, idx) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 p-3 border-2 border-black bg-gray-50 font-mono text-xs sm:text-sm"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="px-2 py-0.5 bg-black text-white font-bold">{idx + 1}</span>
                      <div className="truncate">
                        <div className="font-bold truncate">{item.name}</div>
                        <div className="text-xs text-gray-500">
                          {item.pages} หน้า · {formatBytes(item.size)}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => moveMergeItem(idx, -1)}
                        disabled={idx === 0}
                        className="p-1.5 border-2 border-black bg-white disabled:opacity-30 hover:bg-gray-100"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveMergeItem(idx, 1)}
                        disabled={idx === mergeItems.length - 1}
                        className="p-1.5 border-2 border-black bg-white disabled:opacity-30 hover:bg-gray-100"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setMergeItems((prev) => prev.filter((x) => x.id !== item.id))
                        }
                        className="p-1.5 border-2 border-black bg-red-50 text-red-700 hover:bg-red-100"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
                <div className="pt-3 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setMergeItems([])}
                    className="px-4 py-2.5 font-mono text-xs font-bold border-2 border-black bg-white hover:bg-gray-100"
                  >
                    ล้างรายการ
                  </button>
                  <button
                    type="button"
                    onClick={handleRunMerge}
                    disabled={busy || mergeItems.length < 2}
                    className="px-6 py-2.5 font-mono text-sm font-black border-4 border-black bg-rose-600 text-white hover:bg-rose-700 disabled:bg-gray-300 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] inline-flex items-center gap-2"
                  >
                    <Download className="w-4 h-4" /> รวม PDF ({mergeItems.length} ไฟล์)
                  </button>
                </div>
              </div>
            ) : (
              <div
                onClick={() => mergeInputRef.current?.click()}
                className="border-4 border-dashed border-gray-300 p-10 text-center cursor-pointer hover:bg-rose-50/40 font-mono"
              >
                <Upload className="w-10 h-10 mx-auto text-rose-500 mb-2" />
                <p className="font-bold text-sm">คลิกเพื่อเลือกไฟล์ PDF ตั้งแต่ 2 ไฟล์ขึ้นไป</p>
              </div>
            )}
          </div>
        )}

        {/* 2. SPLIT */}
        {activeTab === "split" && (
          <div className="space-y-5">
            <h2 className="text-lg font-black font-mono">Split / Extract Pages — แยกหน้า PDF</h2>
            <input
              type="file"
              accept=".pdf,application/pdf"
              onChange={(e) => handleSelectSplitFile(e.target.files?.[0] || null)}
              className="block w-full text-sm font-mono file:mr-4 file:py-2 file:px-4 file:border-2 file:border-black file:font-bold file:bg-rose-100 hover:file:bg-rose-200"
            />
            {splitFile && (
              <div className="space-y-4 pt-2 border-t-2 border-gray-200">
                <div className="p-3 bg-gray-50 border-2 border-black font-mono text-xs">
                  ไฟล์: <strong>{splitFile.name}</strong> · ทั้งหมด <strong>{splitPageCount}</strong> หน้า ({formatBytes(splitFile.size)})
                </div>
                <div className="flex flex-wrap gap-4 font-mono text-xs sm:text-sm">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      checked={splitMode === "range"}
                      onChange={() => setSplitMode("range")}
                      className="accent-rose-600"
                    />
                    <span>ดึงเฉพาะช่วงหน้าที่ระบุ (เช่น 1-3, 5, 8-10)</span>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      checked={splitMode === "all"}
                      onChange={() => setSplitMode("all")}
                      className="accent-rose-600"
                    />
                    <span>แยกทุกหน้าเป็นไฟล์เดี่ยว (โหลดเป็น ZIP)</span>
                  </label>
                </div>
                {splitMode === "range" && (
                  <div>
                    <label className="block text-xs font-mono font-bold mb-1">
                      ช่วงหน้า (1 – {splitPageCount})
                    </label>
                    <input
                      type="text"
                      value={splitRange}
                      onChange={(e) => setSplitRange(e.target.value)}
                      placeholder="1-3, 5, 8-10"
                      className="w-full max-w-md h-10 px-3 font-mono text-sm border-2 border-black"
                    />
                  </div>
                )}
                <button
                  type="button"
                  onClick={handleRunSplit}
                  disabled={busy}
                  className="px-6 py-2.5 font-mono text-sm font-black border-4 border-black bg-rose-600 text-white hover:bg-rose-700 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] inline-flex items-center gap-2"
                >
                  <Scissors className="w-4 h-4" />
                  {splitMode === "range" ? "แยกหน้าเป็น PDF ใหม่" : "แยกทุกหน้าเป็น ZIP"}
                </button>
              </div>
            )}
          </div>
        )}

        {/* 3. ORGANIZE / ROTATE / DELETE */}
        {activeTab === "organize" && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-black font-mono">Rotate, Reorder &amp; Delete Pages</h2>
                <p className="text-xs text-gray-600">ดูภาพตัวอย่างทุกหน้า หมุน 90° สลับตำแหน่ง หรือลบหน้าที่ไม่ต้องการ</p>
              </div>
              {orgPages.length > 0 && (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setOrgPages((prev) =>
                        prev.map((p) => ({ ...p, rotation: (p.rotation + 90) % 360 }))
                      )
                    }
                    className="px-3 py-2 font-mono text-xs font-bold border-2 border-black bg-gray-100 hover:bg-gray-200 inline-flex items-center gap-1"
                  >
                    <RotateCw className="w-3.5 h-3.5" /> หมุนทั้งหมด +90°
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveOrganized}
                    disabled={busy}
                    className="px-5 py-2 font-mono text-xs font-black border-4 border-black bg-rose-600 text-white hover:bg-rose-700 shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] inline-flex items-center gap-1.5"
                  >
                    <Download className="w-4 h-4" /> บันทึก PDF ({orgPages.length} หน้า)
                  </button>
                </div>
              )}
            </div>
            <input
              type="file"
              accept=".pdf,application/pdf"
              onChange={(e) => handleSelectOrganizeFile(e.target.files?.[0] || null)}
              className="block w-full text-sm font-mono file:mr-4 file:py-2 file:px-4 file:border-2 file:border-black file:font-bold file:bg-rose-100 hover:file:bg-rose-200"
            />
            {orgPages.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 pt-2">
                {orgPages.map((pg, idx) => (
                  <div
                    key={pg.id}
                    className="border-2 border-black bg-gray-50 p-2 flex flex-col gap-2 shadow-[3px_3px_0px_0px_rgba(0,0,0,1)]"
                  >
                    <div className="relative aspect-[3/4] bg-white border border-gray-300 flex items-center justify-center overflow-hidden">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={pg.thumbUrl}
                        alt={`Page ${idx + 1}`}
                        style={{ transform: `rotate(${pg.rotation}deg)` }}
                        className="max-w-full max-h-full object-contain transition-transform"
                      />
                      <span className="absolute top-1 left-1 px-1.5 py-0.5 bg-black text-white font-mono text-[10px] font-bold">
                        #{idx + 1}
                      </span>
                      {pg.rotation !== 0 && (
                        <span className="absolute top-1 right-1 px-1 py-0.5 bg-yellow-300 text-black font-mono text-[10px] font-bold border border-black">
                          {pg.rotation}°
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-5 gap-1">
                      <button
                        type="button"
                        onClick={() => moveOrgPage(idx, -1)}
                        disabled={idx === 0}
                        title="ย้ายซ้าย"
                        className="p-1 border border-black bg-white disabled:opacity-30 flex justify-center"
                      >
                        <ArrowLeft className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => rotateOrgPage(idx, -90)}
                        title="หมุนซ้าย 90°"
                        className="p-1 border border-black bg-white flex justify-center"
                      >
                        <RotateCcw className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => rotateOrgPage(idx, 90)}
                        title="หมุนขวา 90°"
                        className="p-1 border border-black bg-white flex justify-center"
                      >
                        <RotateCw className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveOrgPage(idx, 1)}
                        disabled={idx === orgPages.length - 1}
                        title="ย้ายขวา"
                        className="p-1 border border-black bg-white disabled:opacity-30 flex justify-center"
                      >
                        <ArrowRight className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setOrgPages((prev) => prev.filter((x) => x.id !== pg.id))
                        }
                        title="ลบหน้านี้"
                        className="p-1 border border-black bg-red-100 text-red-700 flex justify-center"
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

        {/* 4. WATERMARK & PAGE NUMBERS */}
        {activeTab === "watermark" && (
          <div className="space-y-5">
            <h2 className="text-lg font-black font-mono">
              Watermark &amp; Page Numbers (รองรับภาษาไทย 100%)
            </h2>
            <input
              type="file"
              accept=".pdf,application/pdf"
              onChange={(e) => handleSelectWmFile(e.target.files?.[0] || null)}
              className="block w-full text-sm font-mono file:mr-4 file:py-2 file:px-4 file:border-2 file:border-black file:font-bold file:bg-rose-100 hover:file:bg-rose-200"
            />
            {wmFile && (
              <div className="space-y-4 pt-2 border-t-2 border-gray-200">
                <div className="p-2.5 bg-gray-50 border-2 border-black font-mono text-xs">
                  ไฟล์: <strong>{wmFile.name}</strong> ({wmPageCount} หน้า)
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <div className="p-4 border-2 border-black bg-rose-50/40 space-y-3">
                    <label className="inline-flex items-center gap-2 font-mono text-sm font-bold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={wmEnableText}
                        onChange={(e) => setWmEnableText(e.target.checked)}
                        className="w-4 h-4 accent-rose-600"
                      />
                      <span>ใส่ลายน้ำแนวทแยง</span>
                    </label>
                    <input
                      type="text"
                      value={wmText}
                      onChange={(e) => setWmText(e.target.value)}
                      disabled={!wmEnableText}
                      className="w-full h-10 px-3 font-mono text-sm border-2 border-black bg-white disabled:opacity-50"
                    />
                    <div className="grid grid-cols-3 gap-2 font-mono text-xs">
                      <div>
                        <label className="block font-bold mb-1">สี</label>
                        <input
                          type="color"
                          value={wmColor}
                          onChange={(e) => setWmColor(e.target.value)}
                          className="w-full h-9 border-2 border-black"
                        />
                      </div>
                      <div>
                        <label className="block font-bold mb-1">ความทึบ ({Math.round(wmOpacity * 100)}%)</label>
                        <input
                          type="range"
                          min={0.05}
                          max={0.8}
                          step={0.05}
                          value={wmOpacity}
                          onChange={(e) => setWmOpacity(Number(e.target.value))}
                          className="w-full mt-2 accent-rose-600"
                        />
                      </div>
                      <div>
                        <label className="block font-bold mb-1">ขนาด ({wmSize}px)</label>
                        <input
                          type="number"
                          min={16}
                          max={80}
                          value={wmSize}
                          onChange={(e) => setWmSize(Number(e.target.value))}
                          className="w-full h-9 px-2 border-2 border-black bg-white"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="p-4 border-2 border-black bg-blue-50/40 space-y-3">
                    <label className="inline-flex items-center gap-2 font-mono text-sm font-bold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={wmEnablePageNum}
                        onChange={(e) => setWmEnablePageNum(e.target.checked)}
                        className="w-4 h-4 accent-blue-600"
                      />
                      <span>ใส่เลขหน้าอัตโนมัติ</span>
                    </label>
                    <div>
                      <label className="block text-xs font-mono font-bold mb-1">
                        รูปแบบ (ใช้ {"{n}"} และ {"{total}"})
                      </label>
                      <input
                        type="text"
                        value={wmPageNumFormat}
                        onChange={(e) => setWmPageNumFormat(e.target.value)}
                        disabled={!wmEnablePageNum}
                        className="w-full h-10 px-3 font-mono text-sm border-2 border-black bg-white disabled:opacity-50"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-mono font-bold mb-1">ตำแหน่ง</label>
                      <select
                        value={wmPageNumPos}
                        onChange={(e) =>
                          setWmPageNumPos(
                            e.target.value as "bottom-center" | "bottom-right" | "top-right"
                          )
                        }
                        className="w-full h-10 px-2 font-mono text-xs border-2 border-black bg-white"
                      >
                        <option value="bottom-center">ด้านล่างตรงกลาง</option>
                        <option value="bottom-right">ด้านล่างขวา</option>
                        <option value="top-right">ด้านบนขวา</option>
                      </select>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleRunWatermark}
                  disabled={busy}
                  className="px-6 py-2.5 font-mono text-sm font-black border-4 border-black bg-rose-600 text-white hover:bg-rose-700 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] inline-flex items-center gap-2"
                >
                  <Stamp className="w-4 h-4" /> ประทับลายน้ำ &amp; ดาวน์โหลด PDF
                </button>
              </div>
            )}
          </div>
        )}

        {/* 5. COMPRESS */}
        {activeTab === "compress" && (
          <div className="space-y-5">
            <h2 className="text-lg font-black font-mono">Compress PDF — ลดขนาดไฟล์ PDF</h2>
            <input
              type="file"
              accept=".pdf,application/pdf"
              onChange={(e) => {
                setCompFile(e.target.files?.[0] || null);
                setCompResult(null);
                resetMessages();
              }}
              className="block w-full text-sm font-mono file:mr-4 file:py-2 file:px-4 file:border-2 file:border-black file:font-bold file:bg-rose-100 hover:file:bg-rose-200"
            />
            {compFile && (
              <div className="space-y-4 pt-2 border-t-2 border-gray-200">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-mono text-xs">
                  {[
                    {
                      id: "lossless",
                      title: "Lossless Optimize",
                      desc: "คงข้อความคมชัด 100% ลบโครงสร้างส่วนเกิน (เหมาะกับเอกสารข้อความ)",
                    },
                    {
                      id: "balanced",
                      title: "Balanced (แนะนำ)",
                      desc: "บีบอัดภาพระดับ 150 DPI คมชัดอ่านง่าย ลดขนาดได้มาก",
                    },
                    {
                      id: "compact",
                      title: "Compact สูงสุด",
                      desc: "บีบอัดสูงสุดสำหรับส่งอีเมล/ไลน์ (เหมาะกับไฟล์สแกนขนาดใหญ่)",
                    },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        setCompMode(opt.id as "lossless" | "balanced" | "compact")
                      }
                      className={`p-3 text-left border-2 border-black ${
                        compMode === opt.id ? "bg-rose-100 ring-2 ring-rose-600" : "bg-white hover:bg-gray-50"
                      }`}
                    >
                      <div className="font-black text-sm">{opt.title}</div>
                      <div className="text-gray-600 mt-1">{opt.desc}</div>
                    </button>
                  ))}
                </div>
                {compResult && (
                  <div className="p-3 border-2 border-black bg-yellow-50 font-mono text-xs flex flex-wrap gap-4">
                    <span>เดิม: <strong>{formatBytes(compResult.before)}</strong></span>
                    <span>ใหม่: <strong>{formatBytes(compResult.after)}</strong></span>
                    <span className="text-green-700 font-black">
                      {compResult.savedPct >= 0
                        ? `ประหยัดพื้นที่ ${compResult.savedPct}%`
                        : "ไฟล์เดิมเล็กมากอยู่แล้ว"}
                    </span>
                  </div>
                )}
                <button
                  type="button"
                  onClick={handleRunCompress}
                  disabled={busy}
                  className="px-6 py-2.5 font-mono text-sm font-black border-4 border-black bg-rose-600 text-white hover:bg-rose-700 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] inline-flex items-center gap-2"
                >
                  <Minimize2 className="w-4 h-4" /> บีบอัด &amp; ดาวน์โหลด PDF
                </button>
              </div>
            )}
          </div>
        )}

        {/* 6. IMAGES -> PDF */}
        {activeTab === "img2pdf" && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-black font-mono">Images → PDF</h2>
                <p className="text-xs text-gray-600">รองรับ PNG, JPG, WebP, GIF, AVIF รวมเป็นเล่ม PDF เดียว</p>
              </div>
              <button
                type="button"
                onClick={() => imgInputRef.current?.click()}
                className="px-4 py-2 font-mono text-xs font-bold border-2 border-black bg-rose-100 hover:bg-rose-200 shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] inline-flex items-center gap-2"
              >
                <Upload className="w-4 h-4" /> เพิ่มรูปภาพ
              </button>
              <input
                ref={imgInputRef}
                type="file"
                accept="image/*"
                multiple
                onChange={(e) => {
                  handleAddImages(e.target.files);
                  e.target.value = "";
                }}
                className="hidden"
              />
            </div>

            {imgItems.length > 0 && (
              <div className="space-y-4">
                <div className="flex flex-wrap gap-4 font-mono text-xs items-center">
                  <div>
                    <label className="font-bold mr-2">ขนาดหน้า:</label>
                    <select
                      value={imgPageSize}
                      onChange={(e) => setImgPageSize(e.target.value as "fit" | "a4" | "letter")}
                      className="h-9 px-2 border-2 border-black bg-white"
                    >
                      <option value="a4">A4 (จัดกึ่งกลางพอดีหน้า)</option>
                      <option value="letter">US Letter</option>
                      <option value="fit">พอดีขนาดรูปต้นฉบับ (Fit)</option>
                    </select>
                  </div>
                  <div>
                    <label className="font-bold mr-2">ขอบกระดาษ ({imgMargin}px):</label>
                    <input
                      type="number"
                      min={0}
                      max={80}
                      value={imgMargin}
                      onChange={(e) => setImgMargin(Number(e.target.value))}
                      className="w-20 h-9 px-2 border-2 border-black"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-3">
                  {imgItems.map((item, idx) => (
                    <div key={item.id} className="border-2 border-black p-2 bg-gray-50 flex flex-col gap-1.5">
                      <div className="aspect-square bg-white border border-gray-200 overflow-hidden">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={item.previewUrl} alt={item.name} className="w-full h-full object-contain" />
                      </div>
                      <div className="text-[11px] font-mono truncate">{idx + 1}. {item.name}</div>
                      <div className="flex justify-between gap-1">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() =>
                            setImgItems((prev) => {
                              const c = [...prev];
                              [c[idx - 1], c[idx]] = [c[idx], c[idx - 1]];
                              return c;
                            })
                          }
                          className="flex-1 p-1 border border-black bg-white disabled:opacity-30 flex justify-center"
                        >
                          <ArrowLeft className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === imgItems.length - 1}
                          onClick={() =>
                            setImgItems((prev) => {
                              const c = [...prev];
                              [c[idx + 1], c[idx]] = [c[idx], c[idx + 1]];
                              return c;
                            })
                          }
                          className="flex-1 p-1 border border-black bg-white disabled:opacity-30 flex justify-center"
                        >
                          <ArrowRight className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setImgItems((prev) => prev.filter((x) => x.id !== item.id))}
                          className="p-1 border border-black bg-red-100 text-red-700"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setImgItems([])}
                    className="px-4 py-2 font-mono text-xs font-bold border-2 border-black bg-white"
                  >
                    ล้างทั้งหมด
                  </button>
                  <button
                    type="button"
                    onClick={handleRunImg2Pdf}
                    disabled={busy}
                    className="px-6 py-2.5 font-mono text-sm font-black border-4 border-black bg-rose-600 text-white hover:bg-rose-700 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] inline-flex items-center gap-2"
                  >
                    <Download className="w-4 h-4" /> สร้าง PDF ({imgItems.length} รูป)
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* 7. PDF -> IMAGES */}
        {activeTab === "pdf2img" && (
          <div className="space-y-5">
            <h2 className="text-lg font-black font-mono">PDF → Images (PNG / JPG + ZIP)</h2>
            <input
              type="file"
              accept=".pdf,application/pdf"
              onChange={(e) => {
                setP2iFile(e.target.files?.[0] || null);
                setP2iOutputs([]);
                resetMessages();
              }}
              className="block w-full text-sm font-mono file:mr-4 file:py-2 file:px-4 file:border-2 file:border-black file:font-bold file:bg-rose-100 hover:file:bg-rose-200"
            />
            {p2iFile && (
              <div className="flex flex-wrap items-center gap-4 font-mono text-xs pt-2 border-t-2 border-gray-200">
                <div>
                  <label className="font-bold mr-2">รูปแบบภาพ:</label>
                  <select
                    value={p2iFormat}
                    onChange={(e) => setP2iFormat(e.target.value as "png" | "jpeg")}
                    className="h-9 px-2 border-2 border-black bg-white"
                  >
                    <option value="png">PNG (คมชัดสูงสุด)</option>
                    <option value="jpeg">JPG (ไฟล์เล็กกว่า)</option>
                  </select>
                </div>
                <div>
                  <label className="font-bold mr-2">ความละเอียด:</label>
                  <select
                    value={p2iScale}
                    onChange={(e) => setP2iScale(Number(e.target.value))}
                    className="h-9 px-2 border-2 border-black bg-white"
                  >
                    <option value={1}>1x (เร็ว)</option>
                    <option value={1.5}>1.5x (มาตรฐาน)</option>
                    <option value={2}>2x (คมชัด HD · แนะนำ)</option>
                    <option value={3}>3x (Ultra Print)</option>
                  </select>
                </div>
                <button
                  type="button"
                  onClick={handleRunPdf2Img}
                  disabled={busy}
                  className="px-5 py-2 font-mono text-xs font-black border-4 border-black bg-rose-600 text-white hover:bg-rose-700 shadow-[3px_3px_0px_0px_rgba(0,0,0,1)]"
                >
                  แปลงทุกหน้าเป็นรูป
                </button>
                {p2iOutputs.length > 0 && (
                  <button
                    type="button"
                    onClick={handleDownloadAllImagesZip}
                    className="px-5 py-2 font-mono text-xs font-black border-4 border-black bg-green-600 text-white hover:bg-green-700 shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] inline-flex items-center gap-1.5"
                  >
                    <Download className="w-4 h-4" /> ดาวน์โหลดทั้งหมดเป็น ZIP ({p2iOutputs.length})
                  </button>
                )}
              </div>
            )}

            {p2iOutputs.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4 pt-2">
                {p2iOutputs.map((item) => (
                  <div key={item.pageNum} className="border-2 border-black bg-gray-50 p-2 flex flex-col gap-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={item.dataUrl} alt={`Page ${item.pageNum}`} className="w-full border border-gray-300" />
                    <div className="flex items-center justify-between font-mono text-xs">
                      <span>หน้า {item.pageNum} ({formatBytes(item.blob.size)})</span>
                      <button
                        type="button"
                        onClick={() =>
                          triggerDownload(
                            item.blob,
                            `page-${item.pageNum}.${p2iFormat === "png" ? "png" : "jpg"}`
                          )
                        }
                        className="px-2 py-1 border border-black bg-white hover:bg-rose-100 font-bold"
                      >
                        โหลด
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Busy / Feedback */}
        {busy && (
          <div className="mt-5 p-3 border-2 border-black bg-yellow-50 font-mono text-xs font-bold flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-rose-600" />
            <span>{progressMsg || "กำลังประมวลผล..."}</span>
          </div>
        )}
        {statusMsg && !busy && (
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
    </div>
  );
}
