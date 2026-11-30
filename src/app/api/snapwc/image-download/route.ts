import { NextRequest, NextResponse } from "next/server";
import { sanitizeFilename } from "@/lib/utils";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const url = req.nextUrl.searchParams.get("url") || "";
  const name = req.nextUrl.searchParams.get("name") || "image";
  if (!/^https?:\/\//i.test(url)) {
    return NextResponse.json({ error: "Invalid image URL" }, { status: 400 });
  }

  try {
    const parsed = new URL(url);
    const res = await fetch(url, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        Referer: parsed.origin + "/",
      },
      signal: AbortSignal.timeout(15_000),
    });

    if (!res.ok) {
      return NextResponse.json({ error: `Image fetch failed (${res.status})` }, { status: 502 });
    }

    const ct = (res.headers.get("content-type") || "image/jpeg").split(";")[0].trim();
    const ext = ct.includes("png")
      ? "png"
      : ct.includes("webp")
        ? "webp"
        : ct.includes("gif")
          ? "gif"
          : "jpg";
    const buf = Buffer.from(await res.arrayBuffer());
    const safe = sanitizeFilename(name, "image");

    return new NextResponse(buf, {
      status: 200,
      headers: {
        "Content-Type": ct,
        "Content-Disposition": `attachment; filename="${safe}.${ext}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to download image" },
      { status: 500 }
    );
  }
}
