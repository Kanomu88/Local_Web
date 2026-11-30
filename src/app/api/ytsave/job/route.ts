import { NextRequest, NextResponse } from "next/server";
import { verifyCsrfRequest } from "@/lib/csrf";
import { startDownloadJob } from "@/lib/ytsave";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  if (!verifyCsrfRequest(req)) {
    return new NextResponse("CSRF token validation failed", {
      status: 403,
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
    });
  }

  try {
    const body = (await req.json()) as {
      url?: string;
      kind?: "video" | "audio";
      formatId?: string;
      height?: number;
      audioExt?: "M4A" | "MP3";
      title?: string;
    };

    if (!body.url?.trim()) {
      return NextResponse.json({ error: "Missing YouTube URL" }, { status: 400 });
    }

    const job = startDownloadJob({
      url: body.url,
      kind: body.kind === "audio" ? "audio" : "video",
      formatId: body.formatId,
      height: body.height,
      audioExt: body.audioExt,
      title: body.title,
    });

    return NextResponse.json({ ok: true, job });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to start download job." },
      { status: 400 }
    );
  }
}
