import { NextRequest, NextResponse } from "next/server";
import { verifyCsrfRequest } from "@/lib/csrf";
import { parseUniversalMedia } from "@/lib/snapwc";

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
    const body = (await req.json()) as { url?: string };
    if (!body.url?.trim()) {
      return NextResponse.json(
        { error: "Please paste a media URL or share text containing a link." },
        { status: 400 }
      );
    }
    const result = await parseUniversalMedia(body.url);
    return NextResponse.json({ ok: true, data: result });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to parse media link." },
      { status: 400 }
    );
  }
}
