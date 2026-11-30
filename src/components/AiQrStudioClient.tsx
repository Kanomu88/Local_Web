"use client";

import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import QRCode from "qrcode";
import {
  Scissors,
  QrCode,
  Upload,
  Download,
  Loader2,
  Check,
  AlertTriangle,
  Sparkles,
  FileText,
  Palette,
  Wifi,
  Globe,
  User,
  Type,
  Wallet,
  Copy,
  Image as ImageIcon,
  Wand2,
  ZoomIn,
} from "lucide-react";
import {
  buildPromptPayPayload,
  buildWifiPayload,
  buildVcardPayload,
  formatPromptPayDisplay,
} from "@/lib/promptpay";
import { formatBytes, getCookieClient, sanitizeFilename } from "@/lib/utils";

export type StudioMode = "upscale" | "removebg" | "qr";
type BgKind = "transparent" | "white" | "solid" | "gradient";
type QrKind = "promptpay" | "url" | "wifi" | "vcard" | "text";
type DotStyle = "square" | "rounded" | "dots";

const GRADIENTS: Array<{ id: string; label: string; from: string; to: string }> = [
  { id: "studio", label: "Studio Gray", from: "#f8fafc", to: "#cbd5e1" },
  { id: "peach", label: "Shopee Peach", from: "#ffedd5", to: "#fdba74" },
  { id: "mint", label: "Fresh Mint", from: "#d1fae5", to: "#6ee7b7" },
  { id: "sky", label: "Cool Sky", from: "#e0f2fe", to: "#7dd3fc" },
  { id: "lavender", label: "Soft Violet", from: "#ede9fe", to: "#c4b5fd" },
];

const QR_PRESETS = [
  { name: "PromptPay Blue", fg: "#113566", bg: "#ffffff" },
  { name: "Classic Black", fg: "#000000", bg: "#ffffff" },
  { name: "Shopee Orange", fg: "#ee4d2d", bg: "#ffffff" },
  { name: "Emerald", fg: "#065f46", bg: "#ffffff" },
  { name: "Royal Purple", fg: "#4c1d95", bg: "#ffffff" },
];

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

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export function AiQrStudioClient({ initialMode = "upscale" }: { initialMode?: StudioMode }) {
  const [mode, setMode] = useState<StudioMode>(initialMode);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // --- AI UPSCALE & ENHANCE STATE ---
  const [upFile, setUpFile] = useState<File | null>(null);
  const [upUrlInput, setUpUrlInput] = useState("");
  const [upOrigUrl, setUpOrigUrl] = useState<string | null>(null);
  const [upEngine, setUpEngine] = useState<"ai" | "fast">("ai");
  const [upModel, setUpModel] = useState<
    | "high-fidelity-4x"
    | "nomos-uni-2x"
    | "ultrasharp-v2"
    | "clear-reality-4x"
    | "realesrgan-x4plus-anime"
  >("high-fidelity-4x");
  const [upScale, setUpScale] = useState<1 | 2 | 4>(2);
  const [upTextMode, setUpTextMode] = useState(true);
  const [upSharpen, setUpSharpen] = useState(0.2);
  const [upDenoise, setUpDenoise] = useState(0);
  const [upAutoContrast, setUpAutoContrast] = useState(false);
  const [upBrightness, setUpBrightness] = useState(1);
  const [upSaturation, setUpSaturation] = useState(1);
  const [upFormat, setUpFormat] = useState<"png" | "webp" | "jpeg">("png");
  const [upBusy, setUpBusy] = useState(false);
  const [upSplit, setUpSplit] = useState(50);
  const [upZoom, setUpZoom] = useState<1 | 1.5 | 2.5>(1);
  const [upResult, setUpResult] = useState<{
    url: string;
    blob: Blob;
    ext: string;
    inputDims: string;
    outputDims: string;
    origBytes: number;
    outBytes: number;
    elapsedMs: number;
  } | null>(null);

  // --- REMOVE.BG LOCAL STATE ---
  const [rbFile, setRbFile] = useState<File | null>(null);
  const [rbUrlInput, setRbUrlInput] = useState("");
  const [rbOrigUrl, setRbOrigUrl] = useState<string | null>(null);
  const [rbCutoutUrl, setRbCutoutUrl] = useState<string | null>(null);
  const [rbModel, setRbModel] = useState("u2netp");
  const [rbAlphaMatting, setRbAlphaMatting] = useState(false);
  const [rbBusy, setRbBusy] = useState(false);
  const [rbSplit, setRbSplit] = useState(50);

  // Instant Background Replacement controls
  const [bgKind, setBgKind] = useState<BgKind>("transparent");
  const [bgSolidColor, setBgSolidColor] = useState("#fef08a");
  const [bgGradientId, setBgGradientId] = useState("studio");
  const [bgPadding, setBgPadding] = useState(0);
  const [bgShadow, setBgShadow] = useState(false);
  const [rbExportFmt, setRbExportFmt] = useState<"png" | "jpeg" | "webp">("png");
  const [composedUrl, setComposedUrl] = useState<string | null>(null);
  const [composedBlob, setComposedBlob] = useState<Blob | null>(null);
  const cutoutImgRef = useRef<HTMLImageElement | null>(null);

  // --- QR & PROMPTPAY STUDIO STATE ---
  const [qrKind, setQrKind] = useState<QrKind>("promptpay");
  const [ppTarget, setPpTarget] = useState("0812345678");
  const [ppAmount, setPpAmount] = useState("");
  const [shopName, setShopName] = useState("PDFtion Local Shop");
  const [accountName, setAccountName] = useState("ชื่อบัญชีของคุณ");
  const [footerNote, setFooterNote] = useState("สแกนจ่ายได้ทุกแอปธนาคาร · PromptPay");

  const [qrUrl, setQrUrl] = useState("https://github.com");
  const [wifiSsid, setWifiSsid] = useState("MyHomeWiFi");
  const [wifiPass, setWifiPass] = useState("");
  const [wifiEnc, setWifiEnc] = useState<"WPA" | "WEP" | "nopass">("WPA");
  const [vcName, setVcName] = useState("");
  const [vcPhone, setVcPhone] = useState("");
  const [vcEmail, setVcEmail] = useState("");
  const [vcOrg, setVcOrg] = useState("");
  const [vcUrl, setVcUrl] = useState("");
  const [qrText, setQrText] = useState("Hello from PDFtion Local!");

  // QR Design
  const [qrFg, setQrFg] = useState("#113566");
  const [qrBg, setQrBg] = useState("#ffffff");
  const [qrDotStyle, setQrDotStyle] = useState<DotStyle>("rounded");
  const [qrEcc, setQrEcc] = useState<"M" | "Q" | "H">("H");
  const [qrCenterBadge, setQrCenterBadge] = useState<"none" | "promptpay" | "custom">("promptpay");
  const [customLogoUrl, setCustomLogoUrl] = useState<string | null>(null);
  const [qrPngDataUrl, setQrPngDataUrl] = useState<string>("");
  const [qrSvgString, setQrSvgString] = useState<string>("");
  const [qrPayloadError, setQrPayloadError] = useState<string | null>(null);
  const [exportingQrPdf, setExportingQrPdf] = useState(false);
  const [copiedPayload, setCopiedPayload] = useState(false);
  const qrCanvasRef = useRef<HTMLCanvasElement>(null);

  // --- AI UPSCALE RUN ---
  const applyUpscalePreset = (
    preset: "text2x" | "fast2x" | "photo4x" | "clear4x" | "anime4x" | "restore1x"
  ) => {
    if (preset === "text2x") {
      setUpEngine("ai");
      setUpModel("high-fidelity-4x");
      setUpScale(2);
      setUpTextMode(true);
      setUpSharpen(0.2);
      setUpDenoise(0);
      setUpAutoContrast(false);
      setUpBrightness(1);
      setUpSaturation(1);
    } else if (preset === "fast2x") {
      setUpEngine("ai");
      setUpModel("nomos-uni-2x");
      setUpScale(2);
      setUpTextMode(true);
      setUpSharpen(0.2);
      setUpDenoise(0);
      setUpAutoContrast(false);
      setUpBrightness(1);
      setUpSaturation(1);
    } else if (preset === "photo4x") {
      setUpEngine("ai");
      setUpModel("ultrasharp-v2");
      setUpScale(4);
      setUpTextMode(false);
      setUpSharpen(0.2);
      setUpDenoise(0);
      setUpAutoContrast(false);
      setUpBrightness(1);
      setUpSaturation(1.03);
    } else if (preset === "clear4x") {
      setUpEngine("ai");
      setUpModel("clear-reality-4x");
      setUpScale(4);
      setUpTextMode(false);
      setUpSharpen(0.2);
      setUpDenoise(0);
      setUpAutoContrast(false);
      setUpBrightness(1);
      setUpSaturation(1.02);
    } else if (preset === "anime4x") {
      setUpEngine("ai");
      setUpModel("realesrgan-x4plus-anime");
      setUpScale(4);
      setUpTextMode(false);
      setUpSharpen(0.2);
      setUpDenoise(0);
      setUpAutoContrast(false);
      setUpBrightness(1);
      setUpSaturation(1.04);
    } else {
      setUpEngine("ai");
      setUpModel("high-fidelity-4x");
      setUpScale(1);
      setUpTextMode(true);
      setUpSharpen(0.3);
      setUpDenoise(0);
      setUpAutoContrast(false);
      setUpBrightness(1);
      setUpSaturation(1);
    }
  };

  const handleRunUpscale = async () => {
    if (!upFile && !upUrlInput.trim()) {
      setErrorMsg("กรุณาอัปโหลดรูปภาพ หรือวางลิงก์ URL รูปภาพ");
      return;
    }
    setErrorMsg(null);
    setStatusMsg(null);
    setUpBusy(true);
    try {
      const csrf = await ensureCsrfToken();
      const form = new FormData();
      if (upFile) {
        form.append("file", upFile);
      } else {
        form.append("imageUrl", upUrlInput.trim());
        setUpOrigUrl(upUrlInput.trim());
      }
      form.append("engine", upEngine);
      form.append("model", upModel);
      form.append("scale", String(upScale));
      form.append("textMode", String(upTextMode));
      form.append("sharpen", String(upSharpen));
      form.append("denoise", String(upDenoise));
      form.append("autoContrast", String(upAutoContrast));
      form.append("brightness", String(upBrightness));
      form.append("saturation", String(upSaturation));
      form.append("format", upFormat);

      const res = await fetch("/api/studio/upscale", {
        method: "POST",
        headers: { "X-CSRF-Token": csrf },
        body: form,
      });

      if (!res.ok) {
        let msg = `Upscale failed (HTTP ${res.status})`;
        try {
          const j = await res.json();
          if (j.error) msg = j.error;
        } catch {
          // ignore
        }
        throw new Error(msg);
      }

      const mime = res.headers.get("X-Output-Mime") || `image/${upFormat}`;
      const ext = res.headers.get("X-Output-Ext") || upFormat;
      const inputDims = res.headers.get("X-Input-Dims") || "";
      const outputDims = res.headers.get("X-Output-Dims") || "";
      const origBytes = Number(res.headers.get("X-Original-Bytes") || upFile?.size || 0);
      const elapsedMs = Number(res.headers.get("X-Elapsed-Ms") || 0);

      const buf = await res.arrayBuffer();
      const blob = new Blob([buf], { type: mime });
      const url = URL.createObjectURL(blob);

      setUpResult((prev) => {
        if (prev?.url) URL.revokeObjectURL(prev.url);
        return {
          url,
          blob,
          ext,
          inputDims,
          outputDims,
          origBytes,
          outBytes: blob.size,
          elapsedMs,
        };
      });
      setStatusMsg(
        `ปรับภาพคมชัดสำเร็จ! ${inputDims} → ${outputDims} (${(elapsedMs / 1000).toFixed(1)}s · ${formatBytes(blob.size)})`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "ปรับความคมชัดภาพไม่สำเร็จ");
    } finally {
      setUpBusy(false);
    }
  };

  // --- REMOVE.BG RUN ---
  const handleRunRemoveBg = async () => {
    if (!rbFile && !rbUrlInput.trim()) {
      setErrorMsg("กรุณาอัปโหลดรูปภาพ หรือวางลิงก์ URL รูปภาพ");
      return;
    }
    setErrorMsg(null);
    setStatusMsg(null);
    setRbBusy(true);
    try {
      const csrf = await ensureCsrfToken();
      const form = new FormData();
      if (rbFile) {
        form.append("file", rbFile);
      } else {
        form.append("imageUrl", rbUrlInput.trim());
        setRbOrigUrl(rbUrlInput.trim());
      }
      form.append("model", rbModel);
      form.append("alphaMatting", String(rbAlphaMatting));

      const res = await fetch("/api/studio/remove-bg", {
        method: "POST",
        headers: { "X-CSRF-Token": csrf },
        body: form,
      });

      if (!res.ok) {
        let msg = `Remove.bg failed (HTTP ${res.status})`;
        try {
          const j = await res.json();
          if (j.error) msg = j.error;
        } catch {
          // ignore
        }
        throw new Error(msg);
      }

      const buf = await res.arrayBuffer();
      const blob = new Blob([buf], { type: "image/png" });
      const url = URL.createObjectURL(blob);
      setRbCutoutUrl(url);
      setStatusMsg(
        `ไดคัทลบพื้นหลังด้วย AI (${rbModel}) สำเร็จ! (${formatBytes(blob.size)}) — เปลี่ยนสีพื้นหลังด้านล่างได้ทันที`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "ลบพื้นหลังไม่สำเร็จ");
    } finally {
      setRbBusy(false);
    }
  };

  // Instant client-side background compositor whenever cutout or bg settings change
  useEffect(() => {
    if (!rbCutoutUrl) {
      setComposedUrl(null);
      setComposedBlob(null);
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (cancelled) return;
      cutoutImgRef.current = img;
      const pad = Math.round((Math.max(img.naturalWidth, img.naturalHeight) * bgPadding) / 100);
      const w = img.naturalWidth + pad * 2;
      const h = img.naturalHeight + pad * 2;
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d")!;

      if (bgKind === "white" || (bgKind === "transparent" && rbExportFmt === "jpeg")) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, w, h);
      } else if (bgKind === "solid") {
        ctx.fillStyle = bgSolidColor;
        ctx.fillRect(0, 0, w, h);
      } else if (bgKind === "gradient") {
        const g = GRADIENTS.find((x) => x.id === bgGradientId) || GRADIENTS[0];
        const grad = ctx.createLinearGradient(0, 0, w, h);
        grad.addColorStop(0, g.from);
        grad.addColorStop(1, g.to);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
      }

      if (bgShadow) {
        ctx.save();
        ctx.shadowColor = "rgba(0,0,0,0.28)";
        ctx.shadowBlur = Math.max(12, Math.round(w * 0.03));
        ctx.shadowOffsetY = Math.max(6, Math.round(h * 0.015));
        ctx.drawImage(img, pad, pad);
        ctx.restore();
      } else {
        ctx.drawImage(img, pad, pad);
      }

      const mime =
        rbExportFmt === "jpeg"
          ? "image/jpeg"
          : rbExportFmt === "webp"
          ? "image/webp"
          : "image/png";
      canvas.toBlob(
        (blob) => {
          if (cancelled || !blob) return;
          setComposedBlob(blob);
          setComposedUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return URL.createObjectURL(blob);
          });
        },
        mime,
        0.94
      );
    };
    img.src = rbCutoutUrl;
    return () => {
      cancelled = true;
    };
  }, [rbCutoutUrl, bgKind, bgSolidColor, bgGradientId, bgPadding, bgShadow, rbExportFmt]);

  // --- QR PAYLOAD COMPUTATION ---
  const qrPayload = useMemo(() => {
    setQrPayloadError(null);
    try {
      if (qrKind === "promptpay") {
        const res = buildPromptPayPayload({ target: ppTarget, amount: ppAmount });
        return res.payload;
      }
      if (qrKind === "url") return qrUrl.trim() || "https://localhost:3000";
      if (qrKind === "wifi") {
        return buildWifiPayload({
          ssid: wifiSsid || "WiFi",
          password: wifiPass,
          encryption: wifiEnc,
        });
      }
      if (qrKind === "vcard") {
        return buildVcardPayload({
          name: vcName,
          phone: vcPhone,
          email: vcEmail,
          org: vcOrg,
          url: vcUrl,
        });
      }
      return qrText || "PDFtion Local";
    } catch (err) {
      setQrPayloadError(err instanceof Error ? err.message : "Invalid QR data");
      return "";
    }
  }, [
    qrKind,
    ppTarget,
    ppAmount,
    qrUrl,
    wifiSsid,
    wifiPass,
    wifiEnc,
    vcName,
    vcPhone,
    vcEmail,
    vcOrg,
    vcUrl,
    qrText,
  ]);

  // Render QR onto Canvas (1024px HD) & Vector SVG string
  const renderQr = useCallback(async () => {
    if (!qrPayload) {
      setQrPngDataUrl("");
      setQrSvgString("");
      return;
    }

    const effectiveEcc = qrCenterBadge !== "none" ? "H" : qrEcc;
    const qr = QRCode.create(qrPayload, { errorCorrectionLevel: effectiveEcc });
    const count = qr.modules.size;
    const data = qr.modules.data;
    const margin = 4;
    const totalModules = count + margin * 2;
    const canvasSize = 1024;
    const cell = canvasSize / totalModules;

    const isFinder = (r: number, c: number) =>
      (r < 7 && c < 7) || (r < 7 && c >= count - 7) || (r >= count - 7 && c < 7);

    // 1. Build crisp SVG
    const svgParts: string[] = [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalModules} ${totalModules}" width="1024" height="1024">`,
      `<rect width="${totalModules}" height="${totalModules}" fill="${qrBg}"/>`,
    ];

    for (let r = 0; r < count; r++) {
      for (let c = 0; c < count; c++) {
        if (!data[r * count + c]) continue;
        const x = c + margin;
        const y = r + margin;
        if (qrDotStyle === "dots" && !isFinder(r, c)) {
          svgParts.push(
            `<circle cx="${x + 0.5}" cy="${y + 0.5}" r="0.42" fill="${qrFg}"/>`
          );
        } else if (qrDotStyle === "rounded") {
          svgParts.push(
            `<rect x="${x + 0.06}" y="${y + 0.06}" width="0.88" height="0.88" rx="0.28" fill="${qrFg}"/>`
          );
        } else {
          svgParts.push(`<rect x="${x}" y="${y}" width="1.02" height="1.02" fill="${qrFg}"/>`);
        }
      }
    }

    if (qrCenterBadge === "promptpay") {
      const box = totalModules * 0.22;
      const bx = (totalModules - box) / 2;
      svgParts.push(
        `<rect x="${bx}" y="${bx}" width="${box}" height="${box}" rx="${box * 0.22}" fill="#ffffff" stroke="${qrFg}" stroke-width="${totalModules * 0.015}"/>`,
        `<text x="${totalModules / 2}" y="${totalModules / 2 + box * 0.18}" text-anchor="middle" font-family="sans-serif" font-weight="900" font-size="${box * 0.52}" fill="${qrFg}">฿</text>`
      );
    }
    svgParts.push(`</svg>`);
    setQrSvgString(svgParts.join(""));

    // 2. Render HD Canvas PNG
    const canvas = qrCanvasRef.current || document.createElement("canvas");
    canvas.width = canvasSize;
    canvas.height = canvasSize;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = qrBg;
    ctx.fillRect(0, 0, canvasSize, canvasSize);
    ctx.fillStyle = qrFg;

    for (let r = 0; r < count; r++) {
      for (let c = 0; c < count; c++) {
        if (!data[r * count + c]) continue;
        const x = (c + margin) * cell;
        const y = (r + margin) * cell;
        if (qrDotStyle === "dots" && !isFinder(r, c)) {
          ctx.beginPath();
          ctx.arc(x + cell / 2, y + cell / 2, cell * 0.42, 0, Math.PI * 2);
          ctx.fill();
        } else if (qrDotStyle === "rounded") {
          drawRoundedRect(ctx, x + cell * 0.05, y + cell * 0.05, cell * 0.9, cell * 0.9, cell * 0.3);
          ctx.fill();
        } else {
          ctx.fillRect(x, y, cell + 0.5, cell + 0.5);
        }
      }
    }

    const finalize = () => {
      setQrPngDataUrl(canvas.toDataURL("image/png"));
    };

    if (qrCenterBadge === "promptpay") {
      const box = canvasSize * 0.21;
      const bx = (canvasSize - box) / 2;
      ctx.fillStyle = "#ffffff";
      drawRoundedRect(ctx, bx, bx, box, box, box * 0.22);
      ctx.fill();
      ctx.lineWidth = 12;
      ctx.strokeStyle = qrFg;
      ctx.stroke();

      ctx.fillStyle = qrFg;
      ctx.font = `900 ${Math.round(box * 0.52)}px "Noto Sans Thai", system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("฿", canvasSize / 2, canvasSize / 2 - box * 0.06);
      ctx.font = `800 ${Math.round(box * 0.14)}px monospace`;
      ctx.fillText("PROMPTPAY", canvasSize / 2, canvasSize / 2 + box * 0.3);
      finalize();
    } else if (qrCenterBadge === "custom" && customLogoUrl) {
      const logoImg = new Image();
      logoImg.crossOrigin = "anonymous";
      logoImg.onload = () => {
        const box = canvasSize * 0.22;
        const bx = (canvasSize - box) / 2;
        ctx.fillStyle = "#ffffff";
        drawRoundedRect(ctx, bx, bx, box, box, box * 0.2);
        ctx.fill();
        ctx.lineWidth = 10;
        ctx.strokeStyle = qrFg;
        ctx.stroke();
        const pad = box * 0.12;
        ctx.drawImage(logoImg, bx + pad, bx + pad, box - pad * 2, box - pad * 2);
        finalize();
      };
      logoImg.onerror = finalize;
      logoImg.src = customLogoUrl;
    } else {
      finalize();
    }
  }, [qrPayload, qrFg, qrBg, qrDotStyle, qrEcc, qrCenterBadge, customLogoUrl]);

  useEffect(() => {
    renderQr();
  }, [renderQr]);

  const handleExportQrStandeePdf = async () => {
    if (!qrPngDataUrl) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setExportingQrPdf(true);
    try {
      const csrf = await ensureCsrfToken();
      const parsedAmt = ppAmount.trim() ? Number(ppAmount) : 0;
      const res = await fetch("/api/studio/qr-pdf", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrf,
        },
        body: JSON.stringify({
          qrDataUrl: qrPngDataUrl,
          isPromptPay: qrKind === "promptpay",
          headerTitle:
            qrKind === "promptpay"
              ? "THAI QR PAYMENT · พร้อมเพย์"
              : qrKind === "wifi"
              ? `WI-FI: ${wifiSsid}`
              : "SCAN QR CODE",
          shopName,
          accountName: qrKind === "promptpay" ? accountName : "",
          targetDisplay:
            qrKind === "promptpay"
              ? `PromptPay: ${formatPromptPayDisplay(ppTarget)}`
              : qrKind === "url"
              ? qrUrl
              : "",
          amountText:
            qrKind === "promptpay" && parsedAmt > 0
              ? `฿${parsedAmt.toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
              : "",
          footerNote,
          accentColor: qrFg,
        }),
      });
      if (!res.ok) {
        throw new Error(await res.text());
      }
      const buf = await res.arrayBuffer();
      const blob = new Blob([buf], { type: "application/pdf" });
      triggerDownload(blob, `${sanitizeFilename(shopName || "qr-standee", "qr-standee")}.pdf`);
      setStatusMsg("สร้างป้ายตั้งโต๊ะ QR / PromptPay PDF สำเร็จ!");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "ส่งออก PDF ไม่สำเร็จ");
    } finally {
      setExportingQrPdf(false);
    }
  };

  return (
    <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-8 max-w-6xl">
      {/* Banner */}
      <div className="mb-8 border-4 border-black bg-gradient-to-r from-emerald-600 via-teal-600 to-cyan-600 text-white p-6 shadow-[6px_6px_0px_0px_rgba(0,0,0,1)]">
        <div className="inline-flex items-center gap-2 px-2.5 py-0.5 bg-black text-yellow-300 font-mono text-xs font-bold uppercase mb-2 rounded">
          <Sparkles className="w-3.5 h-3.5" /> Real-ESRGAN AI Upscaler · Remove.bg · Thai PromptPay QR
        </div>
        <h1 className="text-2xl sm:text-3xl font-black font-mono tracking-tight">
          AI Image Studio — Upscale ภาพคมชัด 4x · ลบพื้นหลัง · PromptPay QR
        </h1>
        <p className="text-sm sm:text-base text-emerald-50 mt-1">
          ขยายภาพแตก/ภาพเบลอให้คมชัดระดับ HD 2x–4x ด้วย Real-ESRGAN ONNX + ไดคัทลบพื้นหลัง AI + สร้าง QR พร้อมเพย์และป้ายตั้งโต๊ะ PDF
        </p>
      </div>

      {/* Mode Switch */}
      <div className="grid grid-cols-1 sm:grid-cols-3 border-4 border-black bg-white shadow-[6px_6px_0px_0px_rgba(0,0,0,1)] mb-6 font-mono text-xs sm:text-sm font-black">
        <button
          type="button"
          onClick={() => {
            setMode("upscale");
            setErrorMsg(null);
            setStatusMsg(null);
          }}
          className={`py-4 px-3 flex items-center justify-center gap-2 transition-colors ${
            mode === "upscale"
              ? "bg-amber-100 text-amber-950"
              : "bg-white text-gray-600 hover:bg-gray-50"
          }`}
        >
          <Wand2 className="w-4 h-4" />
          <span>AI Upscale (ทำให้ภาพชัด 2x / 4x)</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setMode("removebg");
            setErrorMsg(null);
            setStatusMsg(null);
          }}
          className={`py-4 px-3 flex items-center justify-center gap-2 border-t-4 sm:border-t-0 sm:border-l-4 border-black transition-colors ${
            mode === "removebg"
              ? "bg-emerald-100 text-emerald-950"
              : "bg-white text-gray-600 hover:bg-gray-50"
          }`}
        >
          <Scissors className="w-4 h-4" />
          <span>Remove.bg Local (ลบพื้นหลัง AI)</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setMode("qr");
            setErrorMsg(null);
            setStatusMsg(null);
          }}
          className={`py-4 px-3 flex items-center justify-center gap-2 border-t-4 sm:border-t-0 sm:border-l-4 border-black transition-colors ${
            mode === "qr"
              ? "bg-cyan-100 text-cyan-950"
              : "bg-white text-gray-600 hover:bg-gray-50"
          }`}
        >
          <QrCode className="w-4 h-4" />
          <span>QR Code &amp; PromptPay Studio</span>
        </button>
      </div>

      {/* TAB 0: AI UPSCALE & ENHANCE */}
      {mode === "upscale" && (
        <div className="space-y-6">
          <div className="border-4 border-black bg-white p-5 sm:p-6 shadow-[6px_6px_0px_0px_rgba(0,0,0,1)] space-y-5 font-mono text-xs">
            {/* Quick Presets */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-black text-gray-700 mr-1">โหมดแนะนำ:</span>
              <button
                type="button"
                onClick={() => applyUpscalePreset("text2x")}
                className="px-3 py-1.5 border-2 border-black bg-amber-200 hover:bg-amber-300 font-black"
              >
                ชัดอ่านรู้เรื่อง / เอกสาร·แชท·สลิป (2x แนะนำ)
              </button>
              <button
                type="button"
                onClick={() => applyUpscalePreset("fast2x")}
                className="px-3 py-1.5 border-2 border-black bg-emerald-100 hover:bg-emerald-200 font-bold"
              >
                คมชัดเร็วพิเศษ 2x (NomosUni)
              </button>
              <button
                type="button"
                onClick={() => applyUpscalePreset("photo4x")}
                className="px-3 py-1.5 border-2 border-black bg-orange-100 hover:bg-orange-200 font-bold"
              >
                ภาพถ่าย / สินค้า 4x (UltraSharp V2)
              </button>
              <button
                type="button"
                onClick={() => applyUpscalePreset("clear4x")}
                className="px-3 py-1.5 border-2 border-black bg-yellow-100 hover:bg-yellow-200 font-bold"
              >
                4x เร็วพิเศษ (ClearReality)
              </button>
              <button
                type="button"
                onClick={() => applyUpscalePreset("anime4x")}
                className="px-3 py-1.5 border-2 border-black bg-pink-100 hover:bg-pink-200 font-bold"
              >
                Anime / การ์ตูน 4x
              </button>
              <button
                type="button"
                onClick={() => applyUpscalePreset("restore1x")}
                className="px-3 py-1.5 border-2 border-black bg-sky-100 hover:bg-sky-200 font-bold"
              >
                กู้ภาพเบลอขนาดเดิม (1x)
              </button>
            </div>

            {/* File / URL Input */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
              <div className="md:col-span-5">
                <label className="block font-bold mb-1">1. อัปโหลดรูปที่ต้องการทำให้ชัด</label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    setUpFile(f);
                    setUpResult(null);
                    if (f) {
                      setUpOrigUrl(URL.createObjectURL(f));
                      setUpUrlInput("");
                    }
                  }}
                  className="block w-full text-xs file:mr-2 file:py-2 file:px-3 file:border-2 file:border-black file:font-bold file:bg-amber-100 hover:file:bg-amber-200"
                />
              </div>
              <div className="md:col-span-4">
                <label className="block font-bold mb-1">หรือวางลิงก์ URL รูปภาพ</label>
                <input
                  type="url"
                  value={upUrlInput}
                  onChange={(e) => {
                    setUpUrlInput(e.target.value);
                    if (e.target.value.trim()) setUpFile(null);
                  }}
                  placeholder="https://..."
                  className="w-full h-10 px-3 border-2 border-black bg-white"
                />
              </div>
              <div className="md:col-span-3">
                <label className="block font-bold mb-1">กำลังขยาย (Scale)</label>
                <select
                  value={upScale}
                  onChange={(e) => setUpScale(Number(e.target.value) as 1 | 2 | 4)}
                  className="w-full h-10 px-2 border-2 border-black bg-white font-bold"
                >
                  <option value={2}>2x Super-Sampled (คมกริบที่สุด · แนะนำ)</option>
                  <option value={4}>4x Ultra HD (ขยายใหญ่ 4 เท่า)</option>
                  <option value={1}>1x Restore (แก้เบลอขนาดเดิม)</option>
                </select>
              </div>
            </div>

            {/* Engine + Model + Fine Tuning */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-3 border-t-2 border-gray-200">
              <div className="col-span-2">
                <label className="block font-bold mb-1">AI Engine &amp; โมเดล</label>
                <select
                  value={upEngine === "fast" ? "fast" : upModel}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === "fast") {
                      setUpEngine("fast");
                    } else {
                      setUpEngine("ai");
                      setUpModel(
                        v as
                          | "high-fidelity-4x"
                          | "nomos-uni-2x"
                          | "ultrasharp-v2"
                          | "clear-reality-4x"
                          | "realesrgan-x4plus-anime"
                      );
                    }
                  }}
                  className="w-full h-9 px-2 border-2 border-black bg-white font-bold"
                >
                  <option value="high-fidelity-4x">
                    Upscayl High-Fidelity 4x (รักษาต้นฉบับ · อ่านตัวอักษรไม่เพี้ยน · แนะนำ)
                  </option>
                  <option value="nomos-uni-2x">
                    2xNomosUni Compact (เร็วมาก · คมชัดตัวอักษร/แชท/สกรีนช็อต 2x)
                  </option>
                  <option value="ultrasharp-v2">
                    UltraSharp V2 RealPLKSR (ภาพถ่าย &amp; สินค้า คมจัด 4x)
                  </option>
                  <option value="clear-reality-4x">
                    ClearReality V1 (4x เร็วพิเศษ ภาพทั่วไป)
                  </option>
                  <option value="realesrgan-x4plus-anime">
                    Real-ESRGAN Anime 6B (การ์ตูน 2D / ภาพวาดลายเส้น)
                  </option>
                  <option value="fast">Fast Lanczos + Unsharp (ไม่ใช้ AI · เร็วสุด &lt;1วิ)</option>
                </select>
              </div>

              <div>
                <label className="block font-bold mb-1">ความคมเพิ่ม ({upSharpen.toFixed(1)})</label>
                <input
                  type="range"
                  min={0}
                  max={2.5}
                  step={0.1}
                  value={upSharpen}
                  onChange={(e) => setUpSharpen(Number(e.target.value))}
                  className="w-full mt-2 accent-amber-600"
                />
              </div>

              <div>
                <label className="block font-bold mb-1">ลดนอยส์ ({upDenoise})</label>
                <select
                  value={upDenoise}
                  onChange={(e) => setUpDenoise(Number(e.target.value))}
                  className="w-full h-9 px-2 border-2 border-black bg-white"
                >
                  <option value={0}>ปิด (0)</option>
                  <option value={1}>เบา (1)</option>
                  <option value={2}>ปานกลาง (2)</option>
                </select>
              </div>

              <div>
                <label className="block font-bold mb-1">ความสดสี ({Math.round(upSaturation * 100)}%)</label>
                <input
                  type="range"
                  min={0.7}
                  max={1.4}
                  step={0.05}
                  value={upSaturation}
                  onChange={(e) => setUpSaturation(Number(e.target.value))}
                  className="w-full mt-2 accent-amber-600"
                />
              </div>

              <div>
                <label className="block font-bold mb-1">ไฟล์ผลลัพธ์</label>
                <select
                  value={upFormat}
                  onChange={(e) => setUpFormat(e.target.value as "png" | "webp" | "jpeg")}
                  className="w-full h-9 px-2 border-2 border-black bg-white"
                >
                  <option value="png">PNG (คมสูงสุด)</option>
                  <option value="webp">WebP (คม + เล็ก)</option>
                  <option value="jpeg">JPG (94%)</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-2 cursor-pointer font-bold">
                  <input
                    type="checkbox"
                    checked={upTextMode}
                    onChange={(e) => setUpTextMode(e.target.checked)}
                    className="w-4 h-4 accent-amber-600"
                  />
                  <span>โหมดคมชัดตัวอักษร (ปรับคมไม่ให้สีเพี้ยน/ไม่เกิดขอบหลอก)</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer font-bold">
                  <input
                    type="checkbox"
                    checked={upAutoContrast}
                    onChange={(e) => setUpAutoContrast(e.target.checked)}
                    className="w-4 h-4 accent-amber-600"
                  />
                  <span>Auto-Contrast (ดึงแสงเงาภาพมัว)</span>
                </label>
                <div className="inline-flex items-center gap-2">
                  <span className="font-bold">ความสว่าง ({Math.round(upBrightness * 100)}%):</span>
                  <input
                    type="range"
                    min={0.85}
                    max={1.25}
                    step={0.02}
                    value={upBrightness}
                    onChange={(e) => setUpBrightness(Number(e.target.value))}
                    className="w-24 accent-amber-600"
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={handleRunUpscale}
                disabled={upBusy || (!upFile && !upUrlInput.trim())}
                className="px-6 py-3 font-mono text-sm font-black border-4 border-black bg-amber-400 text-black hover:bg-amber-500 disabled:bg-gray-300 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] inline-flex items-center gap-2"
              >
                {upBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
                {upBusy
                  ? "AI กำลังขยายและปรับคมชัด (ครั้งแรกจะโหลดโมเดลเก็บไว้)..."
                  : `ทำให้ภาพคมชัดทันที (${upScale}x)`}
              </button>
            </div>
          </div>

          {/* Interactive Before / After Upscale Viewer */}
          {upResult && (
            <div className="border-4 border-black bg-white p-5 shadow-[6px_6px_0px_0px_rgba(0,0,0,1)] space-y-4 font-mono text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2.5 py-1 bg-gray-100 border-2 border-black font-bold">
                    เดิม: {upResult.inputDims} ({formatBytes(upResult.origBytes)})
                  </span>
                  <span className="px-2.5 py-1 bg-amber-200 border-2 border-black font-black">
                    ใหม่: {upResult.outputDims} ({formatBytes(upResult.outBytes)})
                  </span>
                  <span className="px-2 py-1 bg-green-100 border border-black font-bold text-green-900">
                    {(upResult.elapsedMs / 1000).toFixed(1)}s
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex items-center border-2 border-black">
                    <span className="px-2 py-1 bg-gray-100 font-bold inline-flex items-center gap-1">
                      <ZoomIn className="w-3.5 h-3.5" /> ซูม:
                    </span>
                    {([1, 1.5, 2.5] as const).map((z) => (
                      <button
                        key={z}
                        type="button"
                        onClick={() => setUpZoom(z)}
                        className={`px-2 py-1 font-bold border-l border-black ${
                          upZoom === z ? "bg-black text-white" : "bg-white hover:bg-gray-100"
                        }`}
                      >
                        {z === 1 ? "พอดี" : `${Math.round(z * 100)}%`}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      const f = new File([upResult.blob], `upscaled.${upResult.ext}`, {
                        type: upResult.blob.type,
                      });
                      setRbFile(f);
                      setRbOrigUrl(upResult.url);
                      setRbCutoutUrl(null);
                      setMode("removebg");
                    }}
                    className="px-3 py-1.5 border-2 border-black bg-emerald-100 hover:bg-emerald-200 font-bold inline-flex items-center gap-1"
                  >
                    <Scissors className="w-3.5 h-3.5" /> ส่งไปลบพื้นหลังต่อ
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const base = sanitizeFilename(
                        (upFile?.name || "image").replace(/\.[^.]+$/, ""),
                        "upscaled"
                      );
                      triggerDownload(upResult.blob, `${base}-${upScale}x-hd.${upResult.ext}`);
                    }}
                    className="px-4 py-1.5 border-2 border-black bg-amber-400 hover:bg-amber-500 text-black font-black shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] inline-flex items-center gap-1.5"
                  >
                    <Download className="w-4 h-4" /> ดาวน์โหลดภาพคมชัด (.{upResult.ext.toUpperCase()})
                  </button>
                </div>
              </div>

              <div className="relative w-full h-[460px] border-2 border-black overflow-hidden select-none bg-[repeating-conic-gradient(#e5e7eb_0%_25%,white_0%_50%)] bg-[length:20px_20px]">
                {/* After (HD Upscaled) */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={upResult.url}
                  alt="AI Upscaled"
                  style={{ transform: `scale(${upZoom})` }}
                  className="absolute inset-0 w-full h-full object-contain pointer-events-none transition-transform"
                />
                {/* Before (Original) */}
                {upOrigUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={upOrigUrl}
                    alt="Original"
                    style={{
                      clipPath: `inset(0 ${100 - upSplit}% 0 0)`,
                      transform: `scale(${upZoom})`,
                    }}
                    className="absolute inset-0 w-full h-full object-contain pointer-events-none transition-transform"
                  />
                )}
                <div
                  style={{ left: `${upSplit}%` }}
                  className="absolute top-0 bottom-0 w-1 bg-black shadow-[0_0_0_2px_white] pointer-events-none"
                />
                <span className="absolute top-2 left-2 px-2 py-0.5 bg-black/85 text-white font-mono text-[10px] font-bold">
                  BEFORE (ต้นฉบับ {upResult.inputDims})
                </span>
                <span className="absolute top-2 right-2 px-2 py-0.5 bg-amber-400 text-black border border-black font-mono text-[10px] font-black">
                  AFTER ({upScale}x HD {upResult.outputDims})
                </span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={upSplit}
                  onChange={(e) => setUpSplit(Number(e.target.value))}
                  aria-label="Upscale comparison slider"
                  className="absolute inset-0 w-full h-full opacity-0 cursor-ew-resize"
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 1: REMOVE.BG LOCAL */}
      {mode === "removebg" && (
        <div className="space-y-6">
          <div className="border-4 border-black bg-white p-5 sm:p-6 shadow-[6px_6px_0px_0px_rgba(0,0,0,1)] space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end font-mono text-xs">
              <div className="md:col-span-4">
                <label className="block font-bold mb-1">1. อัปโหลดรูปจากเครื่อง</label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    setRbFile(f);
                    setRbCutoutUrl(null);
                    if (f) {
                      setRbOrigUrl(URL.createObjectURL(f));
                      setRbUrlInput("");
                    }
                  }}
                  className="block w-full text-xs file:mr-2 file:py-2 file:px-3 file:border-2 file:border-black file:font-bold file:bg-emerald-100 hover:file:bg-emerald-200"
                />
              </div>
              <div className="md:col-span-4">
                <label className="block font-bold mb-1">หรือวางลิงก์รูปสินค้า (เช่นจาก Shopee)</label>
                <input
                  type="url"
                  value={rbUrlInput}
                  onChange={(e) => {
                    setRbUrlInput(e.target.value);
                    if (e.target.value.trim()) setRbFile(null);
                  }}
                  placeholder="https://down-th.img.susercontent.com/..."
                  className="w-full h-10 px-3 border-2 border-black bg-white"
                />
              </div>
              <div className="md:col-span-4">
                <label className="block font-bold mb-1">โมเดล AI (รัน Offline บนเครื่อง)</label>
                <select
                  value={rbModel}
                  onChange={(e) => setRbModel(e.target.value)}
                  className="w-full h-10 px-2 border-2 border-black bg-white font-bold"
                >
                  <option value="u2netp">u2netp — เร็วมาก (4.7 MB · แนะนำ)</option>
                  <option value="isnet-general-use">isnet-general-use — คมกริบสำหรับสินค้า</option>
                  <option value="u2net">u2net — แม่นยำทั่วไป</option>
                  <option value="u2net_human_seg">u2net_human_seg — เฉพาะภาพคน/Portrait</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="inline-flex items-center gap-2 text-xs font-mono cursor-pointer">
                <input
                  type="checkbox"
                  checked={rbAlphaMatting}
                  onChange={(e) => setRbAlphaMatting(e.target.checked)}
                  className="w-4 h-4 accent-emerald-600"
                />
                <span>Alpha Matting (เก็บขอบผม/ขนละเอียดขึ้น — ใช้เวลาเพิ่มเล็กน้อย)</span>
              </label>

              <button
                type="button"
                onClick={handleRunRemoveBg}
                disabled={rbBusy || (!rbFile && !rbUrlInput.trim())}
                className="px-6 py-3 font-mono text-sm font-black border-4 border-black bg-emerald-600 text-white hover:bg-emerald-700 disabled:bg-gray-300 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] inline-flex items-center gap-2"
              >
                {rbBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Scissors className="w-4 h-4" />}
                {rbBusy ? "AI กำลังไดคัท (ครั้งแรกจะโหลดโมเดลเก็บไว้)..." : "ลบพื้นหลังด้วย AI ทันที"}
              </button>
            </div>
          </div>

          {/* Cutout Result & 0ms Background Studio */}
          {rbCutoutUrl && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Preview Slider */}
              <div className="lg:col-span-8 border-4 border-black bg-white p-4 shadow-[6px_6px_0px_0px_rgba(0,0,0,1)] space-y-3">
                <div className="flex justify-between items-center font-mono text-xs font-bold">
                  <span>เลื่อนสไลเดอร์เทียบ Before / After</span>
                  {composedBlob && <span>ขนาดไฟล์ส่งออก: {formatBytes(composedBlob.size)}</span>}
                </div>
                <div className="relative w-full h-[420px] border-2 border-black overflow-hidden select-none bg-[repeating-conic-gradient(#e5e7eb_0%_25%,white_0%_50%)] bg-[length:20px_20px]">
                  {composedUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={composedUrl}
                      alt="Cutout Result"
                      className="absolute inset-0 w-full h-full object-contain pointer-events-none"
                    />
                  )}
                  {rbOrigUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={rbOrigUrl}
                      alt="Original"
                      style={{ clipPath: `inset(0 ${100 - rbSplit}% 0 0)` }}
                      className="absolute inset-0 w-full h-full object-contain pointer-events-none"
                    />
                  )}
                  <div
                    style={{ left: `${rbSplit}%` }}
                    className="absolute top-0 bottom-0 w-1 bg-black shadow-[0_0_0_2px_white] pointer-events-none"
                  />
                  <span className="absolute top-2 left-2 px-2 py-0.5 bg-black/80 text-white font-mono text-[10px] font-bold">
                    ต้นฉบับ
                  </span>
                  <span className="absolute top-2 right-2 px-2 py-0.5 bg-emerald-600 text-white font-mono text-[10px] font-bold">
                    AI CUTOUT
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={rbSplit}
                    onChange={(e) => setRbSplit(Number(e.target.value))}
                    className="absolute inset-0 w-full h-full opacity-0 cursor-ew-resize"
                  />
                </div>
              </div>

              {/* Background Studio Controls */}
              <div className="lg:col-span-4 border-4 border-black bg-white p-4 shadow-[6px_6px_0px_0px_rgba(0,0,0,1)] space-y-4 font-mono text-xs">
                <div className="font-black text-sm flex items-center gap-1.5 border-b-2 border-black pb-2">
                  <Palette className="w-4 h-4 text-emerald-600" /> แต่งพื้นหลังทันที (0ms)
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {[
                    { id: "transparent", label: "โปร่งใส (PNG)" },
                    { id: "white", label: "พื้นขาว (Shopee)" },
                    { id: "solid", label: "สีพื้นกำหนดเอง" },
                    { id: "gradient", label: "ไล่สี Studio" },
                  ].map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => setBgKind(b.id as BgKind)}
                      className={`py-2 px-2 border-2 border-black font-bold ${
                        bgKind === b.id ? "bg-emerald-600 text-white" : "bg-white hover:bg-gray-50"
                      }`}
                    >
                      {b.label}
                    </button>
                  ))}
                </div>

                {bgKind === "solid" && (
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={bgSolidColor}
                      onChange={(e) => setBgSolidColor(e.target.value)}
                      className="w-12 h-9 border-2 border-black"
                    />
                    <div className="flex gap-1.5 flex-wrap">
                      {["#ffffff", "#fef08a", "#fed7aa", "#bbf7d0", "#bfdbfe", "#111827"].map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setBgSolidColor(c)}
                          style={{ backgroundColor: c }}
                          className="w-6 h-6 border-2 border-black"
                        />
                      ))}
                    </div>
                  </div>
                )}

                {bgKind === "gradient" && (
                  <div className="grid grid-cols-2 gap-1.5">
                    {GRADIENTS.map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => setBgGradientId(g.id)}
                        style={{ background: `linear-gradient(135deg, ${g.from}, ${g.to})` }}
                        className={`py-2 px-2 border-2 font-bold text-black ${
                          bgGradientId === g.id ? "border-emerald-700 ring-2 ring-emerald-500" : "border-black"
                        }`}
                      >
                        {g.label}
                      </button>
                    ))}
                  </div>
                )}

                <div>
                  <label className="block font-bold mb-1">ขอบเว้นว่าง Padding ({bgPadding}%)</label>
                  <input
                    type="range"
                    min={0}
                    max={25}
                    value={bgPadding}
                    onChange={(e) => setBgPadding(Number(e.target.value))}
                    className="w-full accent-emerald-600"
                  />
                </div>

                <label className="inline-flex items-center gap-2 cursor-pointer font-bold">
                  <input
                    type="checkbox"
                    checked={bgShadow}
                    onChange={(e) => setBgShadow(e.target.checked)}
                    className="w-4 h-4 accent-emerald-600"
                  />
                  <span>เพิ่มเงา Soft Drop Shadow ให้สินค้าดูลอย</span>
                </label>

                <div>
                  <label className="block font-bold mb-1">รูปแบบไฟล์ดาวน์โหลด</label>
                  <select
                    value={rbExportFmt}
                    onChange={(e) => setRbExportFmt(e.target.value as "png" | "jpeg" | "webp")}
                    className="w-full h-9 px-2 border-2 border-black bg-white"
                  >
                    <option value="png">PNG (รองรับพื้นโปร่งใส)</option>
                    <option value="webp">WebP (คม + ไฟล์เล็ก)</option>
                    <option value="jpeg">JPG (พื้นขาว/สีพื้น)</option>
                  </select>
                </div>

                <button
                  type="button"
                  disabled={!composedBlob}
                  onClick={() => {
                    if (!composedBlob) return;
                    const ext = rbExportFmt === "jpeg" ? "jpg" : rbExportFmt;
                    const base = sanitizeFilename(
                      (rbFile?.name || "product").replace(/\.[^.]+$/, ""),
                      "cutout"
                    );
                    triggerDownload(composedBlob, `${base}-cutout.${ext}`);
                  }}
                  className="w-full py-3 font-mono text-sm font-black border-4 border-black bg-emerald-600 text-white hover:bg-emerald-700 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] inline-flex items-center justify-center gap-2"
                >
                  <Download className="w-4 h-4" /> ดาวน์โหลดภาพไดคัท (.{rbExportFmt.toUpperCase()})
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: QR CODE & PROMPTPAY STUDIO */}
      {mode === "qr" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Config */}
          <div className="lg:col-span-7 border-4 border-black bg-white p-5 shadow-[6px_6px_0px_0px_rgba(0,0,0,1)] space-y-5 font-mono text-xs">
            {/* QR Type Pills */}
            <div className="flex flex-wrap gap-2">
              {[
                { id: "promptpay", label: "PromptPay พร้อมเพย์", icon: <Wallet className="w-3.5 h-3.5" /> },
                { id: "url", label: "ลิงก์เว็บ URL", icon: <Globe className="w-3.5 h-3.5" /> },
                { id: "wifi", label: "Wi-Fi", icon: <Wifi className="w-3.5 h-3.5" /> },
                { id: "vcard", label: "นามบัตร vCard", icon: <User className="w-3.5 h-3.5" /> },
                { id: "text", label: "ข้อความ", icon: <Type className="w-3.5 h-3.5" /> },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setQrKind(t.id as QrKind)}
                  className={`px-3 py-2 border-2 border-black font-bold inline-flex items-center gap-1.5 ${
                    qrKind === t.id ? "bg-cyan-600 text-white" : "bg-white hover:bg-cyan-50"
                  }`}
                >
                  {t.icon} {t.label}
                </button>
              ))}
            </div>

            {/* Form Fields */}
            {qrKind === "promptpay" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 bg-cyan-50/60 border-2 border-black">
                <div>
                  <label className="block font-bold mb-1">เบอร์มือถือ / บัตร ปชช. / e-Wallet</label>
                  <input
                    type="text"
                    value={ppTarget}
                    onChange={(e) => setPpTarget(e.target.value)}
                    placeholder="081-234-5678 หรือ 13 หลัก"
                    className="w-full h-10 px-3 border-2 border-black bg-white text-sm"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">ล็อกยอดเงิน ฿ (เว้นว่าง = ลูกค้ากรอกเอง)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={ppAmount}
                    onChange={(e) => setPpAmount(e.target.value)}
                    placeholder="เช่น 199.00"
                    className="w-full h-10 px-3 border-2 border-black bg-white text-sm"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">ชื่อร้าน (บนป้าย PDF)</label>
                  <input
                    type="text"
                    value={shopName}
                    onChange={(e) => setShopName(e.target.value)}
                    className="w-full h-10 px-3 border-2 border-black bg-white text-sm"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">ชื่อบัญชี (บนป้าย PDF)</label>
                  <input
                    type="text"
                    value={accountName}
                    onChange={(e) => setAccountName(e.target.value)}
                    className="w-full h-10 px-3 border-2 border-black bg-white text-sm"
                  />
                </div>
              </div>
            )}

            {qrKind === "url" && (
              <div>
                <label className="block font-bold mb-1">ลิงก์เว็บไซต์ (URL)</label>
                <input
                  type="url"
                  value={qrUrl}
                  onChange={(e) => setQrUrl(e.target.value)}
                  className="w-full h-10 px-3 border-2 border-black bg-white text-sm"
                />
              </div>
            )}

            {qrKind === "wifi" && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold mb-1">ชื่อ Wi-Fi (SSID)</label>
                  <input
                    type="text"
                    value={wifiSsid}
                    onChange={(e) => setWifiSsid(e.target.value)}
                    className="w-full h-10 px-3 border-2 border-black bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">รหัสผ่าน</label>
                  <input
                    type="text"
                    value={wifiPass}
                    onChange={(e) => setWifiPass(e.target.value)}
                    className="w-full h-10 px-3 border-2 border-black bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">ความปลอดภัย</label>
                  <select
                    value={wifiEnc}
                    onChange={(e) => setWifiEnc(e.target.value as "WPA" | "WEP" | "nopass")}
                    className="w-full h-10 px-2 border-2 border-black bg-white"
                  >
                    <option value="WPA">WPA / WPA2 / WPA3</option>
                    <option value="WEP">WEP</option>
                    <option value="nopass">ไม่มีรหัสผ่าน</option>
                  </select>
                </div>
              </div>
            )}

            {qrKind === "vcard" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={vcName}
                  onChange={(e) => setVcName(e.target.value)}
                  placeholder="ชื่อ-นามสกุล"
                  className="h-10 px-3 border-2 border-black bg-white"
                />
                <input
                  type="text"
                  value={vcPhone}
                  onChange={(e) => setVcPhone(e.target.value)}
                  placeholder="เบอร์โทร"
                  className="h-10 px-3 border-2 border-black bg-white"
                />
                <input
                  type="email"
                  value={vcEmail}
                  onChange={(e) => setVcEmail(e.target.value)}
                  placeholder="อีเมล"
                  className="h-10 px-3 border-2 border-black bg-white"
                />
                <input
                  type="text"
                  value={vcOrg}
                  onChange={(e) => setVcOrg(e.target.value)}
                  placeholder="บริษัท / ร้านค้า"
                  className="h-10 px-3 border-2 border-black bg-white"
                />
                <input
                  type="url"
                  value={vcUrl}
                  onChange={(e) => setVcUrl(e.target.value)}
                  placeholder="เว็บไซต์"
                  className="sm:col-span-2 h-10 px-3 border-2 border-black bg-white"
                />
              </div>
            )}

            {qrKind === "text" && (
              <textarea
                rows={3}
                value={qrText}
                onChange={(e) => setQrText(e.target.value)}
                className="w-full p-3 border-2 border-black bg-white text-sm"
              />
            )}

            {qrPayloadError && (
              <div className="p-2.5 bg-red-50 border-2 border-red-600 text-red-700 font-bold">
                {qrPayloadError}
              </div>
            )}

            {/* Styling Controls */}
            <div className="border-t-2 border-black pt-4 space-y-3">
              <div className="font-black text-sm">ปรับแต่งดีไซน์ QR (QRCode Monkey Style)</div>

              <div className="flex flex-wrap gap-2">
                {QR_PRESETS.map((p) => (
                  <button
                    key={p.name}
                    type="button"
                    onClick={() => {
                      setQrFg(p.fg);
                      setQrBg(p.bg);
                    }}
                    className="px-2.5 py-1 border-2 border-black bg-white hover:bg-gray-100 inline-flex items-center gap-1.5"
                  >
                    <span
                      style={{ backgroundColor: p.fg }}
                      className="w-3.5 h-3.5 inline-block border border-black"
                    />
                    {p.name}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block font-bold mb-1">สี QR</label>
                  <input
                    type="color"
                    value={qrFg}
                    onChange={(e) => setQrFg(e.target.value)}
                    className="w-full h-9 border-2 border-black"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">สีพื้นหลัง</label>
                  <input
                    type="color"
                    value={qrBg}
                    onChange={(e) => setQrBg(e.target.value)}
                    className="w-full h-9 border-2 border-black"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">รูปทรงเม็ด QR</label>
                  <select
                    value={qrDotStyle}
                    onChange={(e) => setQrDotStyle(e.target.value as DotStyle)}
                    className="w-full h-9 px-2 border-2 border-black bg-white"
                  >
                    <option value="rounded">Rounded (ขอบมน)</option>
                    <option value="square">Square (คลาสสิก)</option>
                    <option value="dots">Dots (วงกลม)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold mb-1">โลโก้ตรงกลาง</label>
                  <select
                    value={qrCenterBadge}
                    onChange={(e) =>
                      setQrCenterBadge(e.target.value as "none" | "promptpay" | "custom")
                    }
                    className="w-full h-9 px-2 border-2 border-black bg-white"
                  >
                    <option value="promptpay">ป้าย ฿ PromptPay</option>
                    <option value="none">ไม่มีโลโก้</option>
                    <option value="custom">อัปโหลดโลโก้ร้าน</option>
                  </select>
                </div>
              </div>

              {qrCenterBadge === "custom" && (
                <div>
                  <label className="block font-bold mb-1">
                    <ImageIcon className="w-3.5 h-3.5 inline mr-1" /> เลือกรูปโลโก้ร้าน (PNG/JPG)
                  </label>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) setCustomLogoUrl(URL.createObjectURL(f));
                    }}
                    className="block w-full text-xs file:mr-2 file:py-1.5 file:px-3 file:border-2 file:border-black file:font-bold file:bg-cyan-100"
                  />
                </div>
              )}

              <div>
                <label className="block font-bold mb-1">ข้อความท้ายป้าย PDF</label>
                <input
                  type="text"
                  value={footerNote}
                  onChange={(e) => setFooterNote(e.target.value)}
                  className="w-full h-9 px-3 border-2 border-black bg-white"
                />
              </div>

              {qrPayload && (
                <div className="p-2.5 bg-gray-100 border border-gray-300 flex items-center justify-between gap-2">
                  <code className="text-[10px] break-all text-gray-700">{qrPayload}</code>
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard.writeText(qrPayload);
                      setCopiedPayload(true);
                      setTimeout(() => setCopiedPayload(false), 1500);
                    }}
                    className="px-2 py-1 border border-black bg-white shrink-0 inline-flex items-center gap-1 font-bold"
                  >
                    {copiedPayload ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    Copy
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Right Live Standee Preview & Export */}
          <div className="lg:col-span-5 space-y-4">
            <div className="border-4 border-black bg-white shadow-[6px_6px_0px_0px_rgba(0,0,0,1)] overflow-hidden text-center">
              <div style={{ backgroundColor: qrFg }} className="text-white py-4 px-4">
                <div className="font-mono font-black text-base">
                  {qrKind === "promptpay"
                    ? "THAI QR PAYMENT · พร้อมเพย์"
                    : qrKind === "wifi"
                    ? `WI-FI: ${wifiSsid}`
                    : "SCAN QR CODE"}
                </div>
                {shopName && <div className="text-sm font-bold opacity-95 mt-0.5">{shopName}</div>}
              </div>
              <div className="p-6 flex flex-col items-center">
                <canvas ref={qrCanvasRef} className="hidden" />
                {qrPngDataUrl ? (
                  <div
                    style={{ borderColor: qrFg }}
                    className="p-3 border-4 rounded-xl bg-white inline-block"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={qrPngDataUrl} alt="QR Preview" className="w-56 h-56 block" />
                  </div>
                ) : (
                  <div className="w-56 h-56 border-2 border-dashed border-gray-300 flex items-center justify-center text-xs font-mono text-gray-400">
                    กรอกข้อมูลเพื่อสร้าง QR
                  </div>
                )}

                {qrKind === "promptpay" && ppAmount.trim() && Number(ppAmount) > 0 && (
                  <div className="mt-4 px-4 py-1 rounded-full bg-yellow-100 border-2 border-amber-500 text-amber-900 font-mono text-lg font-black">
                    ฿{Number(ppAmount).toLocaleString("th-TH", { minimumFractionDigits: 2 })}
                  </div>
                )}
                {qrKind === "promptpay" && accountName && (
                  <div className="mt-3 font-bold text-sm text-gray-900">{accountName}</div>
                )}
                {qrKind === "promptpay" && ppTarget && (
                  <div className="text-xs font-mono text-gray-500 mt-0.5">
                    PromptPay: {formatPromptPayDisplay(ppTarget)}
                  </div>
                )}
              </div>
              <div className="py-2.5 px-4 bg-gray-50 border-t-2 border-dashed border-gray-300 text-[11px] text-gray-500">
                {footerNote}
              </div>
            </div>

            {/* Export Buttons */}
            <div className="grid grid-cols-1 gap-2.5 font-mono text-xs font-black">
              <button
                type="button"
                disabled={!qrPngDataUrl}
                onClick={async () => {
                  const res = await fetch(qrPngDataUrl);
                  const blob = await res.blob();
                  triggerDownload(
                    blob,
                    `${sanitizeFilename(shopName || "qrcode", "qrcode")}-1024px.png`
                  );
                }}
                className="py-3 px-4 border-4 border-black bg-cyan-600 text-white hover:bg-cyan-700 disabled:bg-gray-300 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] inline-flex items-center justify-center gap-2"
              >
                <Download className="w-4 h-4" /> ดาวน์โหลดรูป QR (PNG 1024×1024 HD)
              </button>
              <button
                type="button"
                disabled={!qrSvgString}
                onClick={() => {
                  const blob = new Blob([qrSvgString], { type: "image/svg+xml;charset=utf-8" });
                  triggerDownload(
                    blob,
                    `${sanitizeFilename(shopName || "qrcode", "qrcode")}.svg`
                  );
                }}
                className="py-2.5 px-4 border-4 border-black bg-white hover:bg-gray-100 disabled:opacity-40 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] inline-flex items-center justify-center gap-2"
              >
                <Upload className="w-4 h-4 rotate-180" /> ดาวน์โหลดเวกเตอร์ (SVG)
              </button>
              <button
                type="button"
                disabled={!qrPngDataUrl || exportingQrPdf}
                onClick={handleExportQrStandeePdf}
                className="py-3 px-4 border-4 border-black bg-yellow-300 text-black hover:bg-yellow-400 disabled:bg-gray-200 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] inline-flex items-center justify-center gap-2"
              >
                {exportingQrPdf ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <FileText className="w-4 h-4" />
                )}
                {exportingQrPdf
                  ? "กำลังสร้างป้าย PDF..."
                  : "Export ป้ายตั้งโต๊ะ PDF (พร้อมปริ้นต์แปะหน้าร้าน)"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Feedback */}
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
