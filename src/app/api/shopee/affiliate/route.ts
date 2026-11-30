import { NextRequest, NextResponse } from "next/server";
import { verifyCsrfRequest } from "@/lib/csrf";
import { queryShopeeAffiliateApi } from "@/lib/shopee";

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
      appId?: string;
      secret?: string;
      keyword?: string;
      limit?: number;
    };
    const products = await queryShopeeAffiliateApi({
      appId: body.appId || "",
      secret: body.secret || "",
      keyword: body.keyword || "",
      limit: body.limit,
    });
    return NextResponse.json({ ok: true, products });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Affiliate API request failed" },
      { status: 400 }
    );
  }
}
