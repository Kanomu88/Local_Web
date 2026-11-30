import fs from "fs";
import path from "path";
import crypto from "crypto";
import { spawn } from "child_process";
import { NextRequest, NextResponse } from "next/server";
import { verifyCsrfRequest } from "@/lib/csrf";

export const runtime = "nodejs";
export const maxDuration = 300;

const CUTOUT_TMP_DIR = path.join(process.cwd(), ".data", "cutout");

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
      path.join(
        process.env.LOCALAPPDATA || "",
        "Programs",
        "Python",
        "Python312",
        "python.exe"
      ),
      path.join(
        process.env.LOCALAPPDATA || "",
        "Programs",
        "Python",
        "Python311",
        "python.exe"
      ),
      "python",
    ];
    for (const c of candidates) {
      if (c === "python" || fs.existsSync(c)) return c;
    }
  }
  return "python3";
}

function runPythonRembg(
  pythonBin: string,
  scriptPath: string,
  inputPath: string,
  outputPath: string,
  model: string,
  alphaMatting: boolean
): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn(
      pythonBin,
      [scriptPath, inputPath, outputPath, model, String(alphaMatting)],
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
      else reject(new Error(`AI background removal failed (code ${code}): ${stderr.slice(-500)}`));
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

  const jobId = crypto.randomBytes(8).toString("hex");
  const workDir = path.join(CUTOUT_TMP_DIR, jobId);

  try {
    const form = await req.formData();
    const file = form.get("file");
    const imageUrl = String(form.get("imageUrl") || "").trim();
    const model = String(form.get("model") || "u2netp").trim();
    const alphaMatting = form.get("alphaMatting") === "true";

    let inputBuf: Buffer;
    let ext = ".png";

    if (file && file instanceof File) {
      inputBuf = Buffer.from(await file.arrayBuffer());
      ext = (path.extname(file.name) || ".png").replace(/[^a-zA-Z0-9.]/g, "");
    } else if (imageUrl) {
      let parsed: URL;
      try {
        parsed = new URL(imageUrl);
      } catch {
        return NextResponse.json({ error: "Invalid image URL." }, { status: 400 });
      }
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        return NextResponse.json({ error: "Only http/https image URLs are allowed." }, { status: 400 });
      }
      const imgRes = await fetch(imageUrl, {
        signal: AbortSignal.timeout(15_000),
        headers: { "User-Agent": "Mozilla/5.0" },
      });
      if (!imgRes.ok) {
        return NextResponse.json(
          { error: `Failed to download image URL (HTTP ${imgRes.status})` },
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

    fs.mkdirSync(workDir, { recursive: true });
    const inputPath = path.join(workDir, `input${ext}`);
    const outputPath = path.join(workDir, "cutout.png");
    fs.writeFileSync(inputPath, inputBuf);

    const scriptPath = path.join(process.cwd(), "scripts", "remove_bg.py");
    const pythonBin = resolvePythonBin();

    await runPythonRembg(pythonBin, scriptPath, inputPath, outputPath, model, alphaMatting);

    if (!fs.existsSync(outputPath)) {
      throw new Error("Cutout image was not generated.");
    }

    const outBuf = fs.readFileSync(outputPath);

    return new NextResponse(Buffer.from(outBuf), {
      status: 200,
      headers: {
        "Content-Type": "application/octet-stream",
        "Cache-Control": "no-store",
        "X-Output-Mime": "image/png",
        "X-Original-Bytes": String(inputBuf.length),
        "X-Output-Bytes": String(outBuf.length),
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Background removal failed." },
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
