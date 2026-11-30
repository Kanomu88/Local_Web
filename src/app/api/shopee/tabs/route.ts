import { NextRequest, NextResponse } from "next/server";
import { listOpenShopeeTabs } from "@/lib/shopee";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const cdp = req.nextUrl.searchParams.get("cdp") || "http://127.0.0.1:9222";
  try {
    const info = await listOpenShopeeTabs(cdp);
    return NextResponse.json({ ok: true, ...info });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Invalid endpoint" },
      { status: 400 }
    );
  }
}
