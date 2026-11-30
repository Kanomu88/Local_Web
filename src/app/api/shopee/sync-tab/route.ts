import { NextRequest, NextResponse } from "next/server";
import { verifyCsrfRequest } from "@/lib/csrf";
import { readProductsFromOpenShopeeTab } from "@/lib/shopee";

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
    const body = (await req.json()) as {
      cdpEndpoint?: string;
      targetUrl?: string;
      scrollPasses?: number;
    };
    const data = await readProductsFromOpenShopeeTab({
      cdpEndpoint: body.cdpEndpoint,
      targetUrl: body.targetUrl,
      scrollPasses: body.scrollPasses,
    });
    return NextResponse.json({ ok: true, ...data });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to read open Shopee tab." },
      { status: 400 }
    );
  }
}
