import { NextRequest, NextResponse } from "next/server";
import { getApiUsageStats, getDailyUsage, getRecentApiCalls } from "@/lib/api-store";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const days = Math.min(90, Math.max(7, Number(req.nextUrl.searchParams.get("days") || 30)));
  const limit = Math.min(100, Math.max(1, Number(req.nextUrl.searchParams.get("limit") || 20)));

  return NextResponse.json({
    success: true,
    stats: getApiUsageStats(),
    usage: getDailyUsage(days),
    logs: getRecentApiCalls(limit),
  });
}
