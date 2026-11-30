import { NextRequest, NextResponse } from "next/server";
import { revokeApiToken } from "@/lib/api-store";

export const runtime = "nodejs";

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const ok = revokeApiToken(id);
  if (!ok) {
    return NextResponse.json({ success: false, error: "Token not found" }, { status: 404 });
  }
  return NextResponse.json({ success: true });
}
