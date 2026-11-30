import { NextRequest, NextResponse } from "next/server";
import { verifyCsrfRequest } from "@/lib/csrf";
import { startSnapDownloadJob } from "@/lib/snapwc";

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
      category?: "muxed" | "video" | "audio";
      formatId?: string;
      height?: number;
      convertMp3?: boolean;
      title?: string;
    };

    if (!body.url?.trim()) {
      return NextResponse.json({ error: "Missing source URL" }, { status: 400 });
    }

    const job = startSnapDownloadJob({
      url: body.url.trim(),
      category: body.category || "muxed",
      formatId: body.formatId,
      height: body.height,
      convertMp3: body.convertMp3,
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
