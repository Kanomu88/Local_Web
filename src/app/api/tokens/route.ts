import { NextRequest, NextResponse } from "next/server";
import { createApiToken, listApiTokens } from "@/lib/api-store";

export const runtime = "nodejs";

export async function GET() {
  return NextResponse.json({ success: true, tokens: listApiTokens() });
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { name?: string };
    if (!body.name?.trim()) {
      return NextResponse.json(
        { success: false, error: "Please enter a token name" },
        { status: 400 }
      );
    }
    const created = createApiToken(body.name);
    return NextResponse.json({
      success: true,
      token: {
        ...created.record,
        token: created.token,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : "Failed to create token" },
      { status: 500 }
    );
  }
}
