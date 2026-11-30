import fs from "fs";
import path from "path";
import crypto from "crypto";
import { spawn } from "child_process";
import { NextRequest, NextResponse } from "next/server";
import { verifyCsrfRequest } from "@/lib/csrf";
import { resolveFfmpegPath } from "@/lib/ytsave";

export const runtime = "nodejs";
export const maxDuration = 300;

const MEDIA_TMP_DIR = path.join(process.cwd(), ".data", "media");

function isValidTimeSpec(val: string): boolean {
  if (!val) return false;
  return /^\d+(\.\d+)?$/.test(val) || /^\d{1,2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(val);
}

function runFfmpeg(ffmpegBin: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegBin, args, { windowsHide: true });
    let stderr = "";
    proc.stderr.on("data", (d) => {
      stderr += d.toString();
      if (stderr.length > 4000) stderr = stderr.slice(-4000);
    });
    proc.on("error", (err) => reject(err));
    proc.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`FFmpeg failed (code ${code}): ${stderr.slice(-400)}`));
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

  const ffmpegBin = resolveFfmpegPath();
  if (!ffmpegBin) {
    return NextResponse.json({ error: "FFmpeg binary not found on server." }, { status: 500 });
  }

  const jobId = crypto.randomBytes(8).toString("hex");
  const workDir = path.join(MEDIA_TMP_DIR, jobId);

  try {
    const form = await req.formData();
    const file = form.get("file");
    if (!file || !(file instanceof File)) {
      return NextResponse.json({ error: "No media file provided." }, { status: 400 });
    }

    const format = String(form.get("format") || "mp4").toLowerCase();
    const crf = Math.max(16, Math.min(36, Number(form.get("crf") || 23)));
    const scaleHeight = Number(form.get("scaleHeight") || 0);
    const audioBitrate = String(form.get("audioBitrate") || "192k");
    const gifFps = Math.max(5, Math.min(24, Number(form.get("gifFps") || 12)));
    const gifWidth = Math.max(200, Math.min(960, Number(form.get("gifWidth") || 480)));
    const mute = form.get("mute") === "true";
    const startTime = String(form.get("startTime") || "").trim();
    const endTime = String(form.get("endTime") || "").trim();

    fs.mkdirSync(workDir, { recursive: true });
    const origExt = (path.extname(file.name) || ".bin").replace(/[^a-zA-Z0-9.]/g, "");
    const inputPath = path.join(workDir, `input${origExt}`);
    const inputBuf = Buffer.from(await file.arrayBuffer());
    fs.writeFileSync(inputPath, inputBuf);

    const allowedFormats: Record<string, { ext: string; mime: string }> = {
      mp4: { ext: "mp4", mime: "video/mp4" },
      webm: { ext: "webm", mime: "video/webm" },
      gif: { ext: "gif", mime: "image/gif" },
      mp3: { ext: "mp3", mime: "audio/mpeg" },
      m4a: { ext: "m4a", mime: "audio/mp4" },
      wav: { ext: "wav", mime: "audio/wav" },
      flac: { ext: "flac", mime: "audio/flac" },
    };

    const meta = allowedFormats[format] || allowedFormats.mp4;
    const outputPath = path.join(workDir, `output.${meta.ext}`);

    const args: string[] = ["-y"];
    if (startTime && isValidTimeSpec(startTime)) {
      args.push("-ss", startTime);
    }
    args.push("-i", inputPath);
    if (endTime && isValidTimeSpec(endTime)) {
      args.push("-to", endTime);
    }

    const safeBitrate = ["128k", "192k", "256k", "320k"].includes(audioBitrate)
      ? audioBitrate
      : "192k";

    if (meta.ext === "mp4") {
      args.push("-c:v", "libx264", "-preset", "veryfast", "-crf", String(crf), "-pix_fmt", "yuv420p");
      if (scaleHeight > 0 && [480, 720, 1080].includes(scaleHeight)) {
        args.push("-vf", `scale=-2:'min(${scaleHeight},ih)'`);
      }
      if (mute) {
        args.push("-an");
      } else {
        args.push("-c:a", "aac", "-b:a", safeBitrate);
      }
      args.push("-movflags", "+faststart");
    } else if (meta.ext === "webm") {
      args.push("-c:v", "libvpx-vp9", "-crf", String(Math.min(40, crf + 6)), "-b:v", "0", "-deadline", "realtime");
      if (scaleHeight > 0 && [480, 720, 1080].includes(scaleHeight)) {
        args.push("-vf", `scale=-2:'min(${scaleHeight},ih)'`);
      }
      if (mute) {
        args.push("-an");
      } else {
        args.push("-c:a", "libopus", "-b:a", "128k");
      }
    } else if (meta.ext === "gif") {
      const vf = `fps=${gifFps},scale=${gifWidth}:-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=128[p];[s1][p]paletteuse=dither=bayer`;
      args.push("-vf", vf, "-loop", "0");
    } else if (meta.ext === "mp3") {
      args.push("-vn", "-c:a", "libmp3lame", "-b:a", safeBitrate);
    } else if (meta.ext === "m4a") {
      args.push("-vn", "-c:a", "aac", "-b:a", safeBitrate);
    } else if (meta.ext === "wav") {
      args.push("-vn", "-c:a", "pcm_s16le");
    } else if (meta.ext === "flac") {
      args.push("-vn", "-c:a", "flac");
    }

    args.push(outputPath);

    await runFfmpeg(ffmpegBin, args);

    if (!fs.existsSync(outputPath)) {
      throw new Error("Output file was not created by FFmpeg.");
    }
    const outBuf = fs.readFileSync(outputPath);

    return new NextResponse(Buffer.from(outBuf), {
      status: 200,
      headers: {
        "Content-Type": "application/octet-stream",
        "Cache-Control": "no-store",
        "X-Original-Bytes": String(inputBuf.length),
        "X-Output-Bytes": String(outBuf.length),
        "X-Output-Mime": meta.mime,
        "X-Output-Ext": meta.ext,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Media conversion failed." },
      { status: 500 }
    );
  } finally {
    try {
      fs.rmSync(workDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup error
    }
  }
}
