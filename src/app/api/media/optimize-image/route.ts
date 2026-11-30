import { NextRequest, NextResponse } from "next/server";
import sharp from "sharp";
import { verifyCsrfRequest } from "@/lib/csrf";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  if (!verifyCsrfRequest(req)) {
    return new NextResponse("CSRF token validation failed", {
      status: 403,
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
    });
  }

  try {
    const form = await req.formData();
    const file = form.get("file");
    if (!file || !(file instanceof File)) {
      return NextResponse.json({ error: "No image file provided." }, { status: 400 });
    }

    const format = String(form.get("format") || "webp").toLowerCase();
    const quality = Math.max(1, Math.min(100, Number(form.get("quality") || 80)));
    const widthRaw = Number(form.get("width") || 0);
    const heightRaw = Number(form.get("height") || 0);
    const fit = String(form.get("fit") || "inside") as "inside" | "cover" | "fill";
    const lossless = form.get("lossless") === "true";
    const grayscale = form.get("grayscale") === "true";
    const stripMetadata = form.get("stripMetadata") !== "false";
    const rotate = Number(form.get("rotate") || 0);

    const inputBuf = Buffer.from(await file.arrayBuffer());
    let pipeline = sharp(inputBuf, { animated: format === "webp" || format === "gif" });

    if (rotate && [90, 180, 270].includes(rotate)) {
      pipeline = pipeline.rotate(rotate);
    } else {
      pipeline = pipeline.rotate(); // auto-orient EXIF
    }

    if (widthRaw > 0 || heightRaw > 0) {
      pipeline = pipeline.resize({
        width: widthRaw > 0 ? Math.min(8000, Math.round(widthRaw)) : undefined,
        height: heightRaw > 0 ? Math.min(8000, Math.round(heightRaw)) : undefined,
        fit: ["inside", "cover", "fill"].includes(fit) ? fit : "inside",
        withoutEnlargement: true,
      });
    }

    if (grayscale) {
      pipeline = pipeline.grayscale();
    }

    if (!stripMetadata) {
      pipeline = pipeline.keepMetadata();
    }

    let outMime = "image/webp";
    let outExt = "webp";

    if (format === "jpeg" || format === "jpg") {
      pipeline = pipeline.jpeg({ quality, mozjpeg: true });
      outMime = "image/jpeg";
      outExt = "jpg";
    } else if (format === "png") {
      pipeline = pipeline.png({
        compressionLevel: 9,
        palette: !lossless,
        quality: lossless ? 100 : quality,
      });
      outMime = "image/png";
      outExt = "png";
    } else if (format === "avif") {
      pipeline = pipeline.avif({ quality, lossless, effort: 4 });
      outMime = "image/avif";
      outExt = "avif";
    } else {
      pipeline = pipeline.webp({ quality, lossless, effort: 4 });
      outMime = "image/webp";
      outExt = "webp";
    }

    const { data, info } = await pipeline.toBuffer({ resolveWithObject: true });

    return new NextResponse(Buffer.from(data), {
      status: 200,
      headers: {
        "Content-Type": "application/octet-stream",
        "Cache-Control": "no-store",
        "X-Original-Bytes": String(inputBuf.length),
        "X-Output-Bytes": String(data.length),
        "X-Output-Width": String(info.width),
        "X-Output-Height": String(info.height),
        "X-Output-Mime": outMime,
        "X-Output-Ext": outExt,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Image optimization failed." },
      { status: 500 }
    );
  }
}
