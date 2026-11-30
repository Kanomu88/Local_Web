import fs from "fs";
import { Readable } from "stream";
import { NextRequest, NextResponse } from "next/server";
import { getSnapJob } from "@/lib/snapwc";

export const runtime = "nodejs";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const job = getSnapJob(id);
  if (!job || job.status !== "done" || !job.filePath || !fs.existsSync(job.filePath)) {
    return NextResponse.json({ error: "File not ready or expired" }, { status: 404 });
  }

  const stat = fs.statSync(job.filePath);
  const filename = job.filename || "media.mp4";
  const lower = filename.toLowerCase();
  const mime = lower.endsWith(".mp3")
    ? "audio/mpeg"
    : lower.endsWith(".m4a")
      ? "audio/mp4"
      : lower.endsWith(".webm")
        ? "video/webm"
        : "video/mp4";

  const nodeStream = fs.createReadStream(job.filePath);
  const webStream = Readable.toWeb(nodeStream) as ReadableStream;

  return new NextResponse(webStream, {
    status: 200,
    headers: {
      "Content-Type": mime,
      "Content-Length": String(stat.size),
      "Content-Disposition": `attachment; filename="${filename.replace(/"/g, "")}"`,
      "Cache-Control": "no-store",
    },
  });
}
