import { NextRequest, NextResponse } from "next/server";
import JSZip from "jszip";
import { verifyCsrfRequest } from "@/lib/csrf";
import { sanitizeFilename } from "@/lib/utils";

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
    const body = (await req.json()) as { urls?: string[]; title?: string };
    const urls = Array.isArray(body.urls)
      ? body.urls.filter((u) => typeof u === "string" && /^https?:\/\//i.test(u)).slice(0, 40)
      : [];

    if (urls.length === 0) {
      return NextResponse.json({ error: "No image URLs provided" }, { status: 400 });
    }

    const zip = new JSZip();
    let added = 0;

    await Promise.all(
      urls.map(async (u, idx) => {
        try {
          const parsed = new URL(u);
          const res = await fetch(u, {
            headers: {
              "User-Agent":
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
              Referer: parsed.origin + "/",
            },
            signal: AbortSignal.timeout(12_000),
          });
          if (!res.ok) return;
          const ct = (res.headers.get("content-type") || "").toLowerCase();
          const ext = ct.includes("png")
            ? "png"
            : ct.includes("webp")
              ? "webp"
              : ct.includes("gif")
                ? "gif"
                : "jpg";
          const bytes = new Uint8Array(await res.arrayBuffer());
          if (bytes.byteLength > 0) {
            zip.file(`image-${String(idx + 1).padStart(2, "0")}.${ext}`, bytes);
            added++;
          }
        } catch {
          // skip failed image
        }
      })
    );

    if (added === 0) {
      return NextResponse.json({ error: "Could not download any images for ZIP." }, { status: 502 });
    }

    const zipBytes = await zip.generateAsync({ type: "uint8array" });
    const safe = sanitizeFilename(body.title || "snapwc-images", "snapwc-images");

    return new NextResponse(Buffer.from(zipBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${safe}-images.zip"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to build images ZIP" },
      { status: 500 }
    );
  }
}
