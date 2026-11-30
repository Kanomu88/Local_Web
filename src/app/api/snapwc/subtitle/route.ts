import { NextRequest, NextResponse } from "next/server";
import { downloadUniversalSubtitle } from "@/lib/snapwc";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const url = sp.get("url") || "";
  const lang = sp.get("lang") || "en";
  const fmt = sp.get("fmt") === "vtt" ? "vtt" : "srt";
  const isAuto = sp.get("auto") === "1";
  const title = sp.get("title") || "subtitles";

  if (!/^https?:\/\//i.test(url)) {
    return NextResponse.json({ error: "Missing or invalid URL" }, { status: 400 });
  }

  try {
    const res = await downloadUniversalSubtitle({ url, lang, format: fmt, isAuto, title });
    return new NextResponse(new Uint8Array(res.content), {
      status: 200,
      headers: {
        "Content-Type": res.mime,
        "Content-Disposition": `attachment; filename="${res.filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to download subtitle" },
      { status: 400 }
    );
  }
}
