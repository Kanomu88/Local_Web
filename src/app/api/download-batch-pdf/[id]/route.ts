import { NextRequest, NextResponse } from "next/server";
import { isValidBatchId, readBatchArtifact } from "@/lib/batch-store";

export const runtime = "nodejs";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!isValidBatchId(id)) {
    return NextResponse.json({ error: "Invalid Batch ID format" }, { status: 400 });
  }

  const bytes = readBatchArtifact("pdf", id);
  if (!bytes) {
    return NextResponse.json(
      { error: "Combined PDF not found or expired" },
      { status: 404 }
    );
  }

  return new NextResponse(new Uint8Array(bytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="pdftion-combined-${id.slice(0, 8)}.pdf"`,
      "Cache-Control": "no-store",
    },
  });
}
