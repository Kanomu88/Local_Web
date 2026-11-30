import fs from "fs";
import path from "path";
import crypto from "crypto";
import { spawn } from "child_process";
import sharp from "sharp";
import { NextRequest, NextResponse } from "next/server";
import { verifyCsrfRequest } from "@/lib/csrf";

export const runtime = "nodejs";
export const maxDuration = 300;

const UPSCALE_TMP_DIR = path.join(process.cwd(), ".data", "upscale");

function resolvePythonBin(): string {
  if (process.env.PYTHON_PATH && fs.existsSync(process.env.PYTHON_PATH)) {
    return process.env.PYTHON_PATH;
  }
  const venvLinux = path.join(process.cwd(), ".venv", "bin", "python");
  if (fs.existsSync(venvLinux)) return venvLinux;
  const venvWin = path.join(process.cwd(), ".venv", "Scripts", "python.exe");
  if (fs.existsSync(venvWin)) return venvWin;

  if (process.platform === "win32") {
    const candidates = [
      path.join(process.env.LOCALAPPDATA || "", "Programs", "Python", "Python312", "python.exe"),
      path.join(process.env.LOCALAPPDATA || "", "Programs", "Python", "Python311", "python.exe"),
      "python",
    ];
    for (const c of candidates) {
      if (c === "python" || fs.existsSync(c)) return c;
    }
  }
  return "python3";
}

function runPythonUpscale(
  pythonBin: string,
  scriptPath: string,
  inputPath: string,
  outputPath: string,
  model: string,
  scale: number,
  textMode: boolean
): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn(
      pythonBin,
      [scriptPath, inputPath, outputPath, model, String(scale), textMode ? "true" : "false"],
      { windowsHide: true }
    );
    let stderr = "";
    proc.stderr.on("data", (d) => {
      stderr += d.toString();
      if (stderr.length > 4000) stderr = stderr.slice(-4000);
    });
    proc.on("error", (err) => reject(err));
    proc.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`AI Upscale failed (code ${code}): ${stderr.slice(-500)}`));
    });
  });
}

export async function POST(req: NextRequest) {
  if (!verifyCsrfRequest(req)) {
    return new NextResponse("CSRF token validation failed", {
      status: 403,
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
    });
  }

  const startedAt = Date.now();
  const jobId = crypto.randomBytes(8).toString("hex");
  const workDir = path.join(UPSCALE_TMP_DIR, jobId);

  try {
    const form = await req.formData();
    const file = form.get("file");
    const imageUrl = String(form.get("imageUrl") || "").trim();

    const engine = String(form.get("engine") || "ai").toLowerCase(); // "ai" | "fast"
    const model = String(form.get("model") || "high-fidelity-4x").trim();
    const scaleRaw = Number(form.get("scale") || 2);
    const scale = [1, 2, 4].includes(scaleRaw) ? scaleRaw : 2;
    const textMode = form.get("textMode") === "true";

    const sharpen = Math.max(0, Math.min(3, Number(form.get("sharpen") ?? 0.2)));
    const denoise = Math.max(0, Math.min(3, Number(form.get("denoise") ?? 0)));
    const autoContrast = form.get("autoContrast") === "true";
    const brightness = Math.max(0.7, Math.min(1.4, Number(form.get("brightness") ?? 1)));
    const saturation = Math.max(0.5, Math.min(1.6, Number(form.get("saturation") ?? 1)));
    const format = String(form.get("format") || "png").toLowerCase();

    let inputBuf: Buffer;

    if (file && file instanceof File) {
      inputBuf = Buffer.from(await file.arrayBuffer());
    } else if (imageUrl) {
      let parsed: URL;
      try {
        parsed = new URL(imageUrl);
      } catch {
        return NextResponse.json({ error: "Invalid image URL." }, { status: 400 });
      }
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        return NextResponse.json(
          { error: "Only http/https image URLs are allowed." },
          { status: 400 }
        );
      }
      const imgRes = await fetch(imageUrl, {
        signal: AbortSignal.timeout(15_000),
        headers: { "User-Agent": "Mozilla/5.0" },
      });
      if (!imgRes.ok) {
        return NextResponse.json(
          { error: `Failed to fetch image URL (HTTP ${imgRes.status})` },
          { status: 400 }
        );
      }
      inputBuf = Buffer.from(await imgRes.arrayBuffer());
    } else {
      return NextResponse.json(
        { error: "Please upload an image file or provide an image URL." },
        { status: 400 }
      );
    }

    // Auto-orient EXIF first and get original metadata
    const orientedInput = await sharp(inputBuf).rotate().png().toBuffer({ resolveWithObject: true });
    const origW = orientedInput.info.width;
    const origH = orientedInput.info.height;

    let stageBuf: Buffer = orientedInput.data;

    if (engine === "ai") {
      fs.mkdirSync(workDir, { recursive: true });
      const inputPath = path.join(workDir, "input.png");
      const outputPath = path.join(workDir, "upscaled.png");
      fs.writeFileSync(inputPath, orientedInput.data);

      const scriptPath = path.join(process.cwd(), "scripts", "upscale_image.py");
      const pythonBin = resolvePythonBin();
      await runPythonUpscale(pythonBin, scriptPath, inputPath, outputPath, model, scale, textMode);

      if (!fs.existsSync(outputPath)) {
        throw new Error("Upscaled output file was not produced.");
      }
      stageBuf = fs.readFileSync(outputPath);
    } else if (scale > 1) {
      const targetW = Math.min(8192, origW * scale);
      const targetH = Math.min(8192, origH * scale);
      stageBuf = await sharp(stageBuf)
        .resize({
          width: targetW,
          height: targetH,
          fit: "inside",
          kernel: sharp.kernel.lanczos3,
        })
        .png()
        .toBuffer();
    }

    // Post-enhancement polish via Sharp (Denoise, Auto-Contrast, Unsharp Mask, Brightness/Saturation)
    let pipeline = sharp(stageBuf);

    if (denoise > 0) {
      // Median filter size 3 or 5 removes color speckle noise cleanly
      pipeline = pipeline.median(denoise >= 2 ? 5 : 3);
    }

    if (autoContrast) {
      pipeline = pipeline.normalize();
    }

    if (Math.abs(brightness - 1) > 0.01 || Math.abs(saturation - 1) > 0.01) {
      pipeline = pipeline.modulate({ brightness, saturation });
    }

    if (sharpen > 0) {
      if (engine === "ai") {
        // Halo-clamped gentle edge sharpening so text & fine strokes stay crisp without ringing
        const sigma = 0.5 + sharpen * 0.3;
        pipeline = pipeline.sharpen({
          sigma,
          m1: 0.2,
          m2: 0.6 + sharpen * 0.75,
          x1: 2.0,
          y2: 12,
          y3: 12,
        });
      } else {
        const sigma = 0.6 + sharpen * 0.45;
        pipeline = pipeline.sharpen({
          sigma,
          m1: 0.5 + sharpen * 0.3,
          m2: 1.2 + sharpen * 0.7,
          x1: 2.0,
          y2: 18,
          y3: 18,
        });
      }
    }

    let outMime = "image/png";
    let outExt = "png";
    if (format === "jpeg" || format === "jpg") {
      pipeline = pipeline.flatten({ background: "#ffffff" }).jpeg({ quality: 94, mozjpeg: true });
      outMime = "image/jpeg";
      outExt = "jpg";
    } else if (format === "webp") {
      pipeline = pipeline.webp({ quality: 92, effort: 4 });
      outMime = "image/webp";
      outExt = "webp";
    } else {
      pipeline = pipeline.png({ compressionLevel: 6 });
      outMime = "image/png";
      outExt = "png";
    }

    const { data, info } = await pipeline.toBuffer({ resolveWithObject: true });

    return new NextResponse(Buffer.from(data), {
      status: 200,
      headers: {
        "Content-Type": "application/octet-stream",
        "Cache-Control": "no-store",
        "X-Output-Mime": outMime,
        "X-Output-Ext": outExt,
        "X-Input-Dims": `${origW}x${origH}`,
        "X-Output-Dims": `${info.width}x${info.height}`,
        "X-Original-Bytes": String(inputBuf.length),
        "X-Output-Bytes": String(data.length),
        "X-Elapsed-Ms": String(Date.now() - startedAt),
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Image upscale/enhancement failed." },
      { status: 500 }
    );
  } finally {
    try {
      fs.rmSync(workDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup
    }
  }
}
