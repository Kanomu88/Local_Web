import { NextRequest, NextResponse } from "next/server";
import { getSnapJob, subscribeSnapJob } from "@/lib/snapwc";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!getSnapJob(id)) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      let closed = false;
      let unsub: (() => void) | null = null;

      const close = () => {
        if (closed) return;
        closed = true;
        if (unsub) unsub();
        try {
          controller.close();
        } catch {
          // ignore
        }
      };

      const hb = setInterval(() => {
        if (closed) return clearInterval(hb);
        try {
          controller.enqueue(encoder.encode(": keepalive\n\n"));
        } catch {
          clearInterval(hb);
          close();
        }
      }, 15_000);

      unsub = subscribeSnapJob(id, (state) => {
        if (closed) return;
        const payload = {
          id: state.id,
          status: state.status,
          progress: state.progress,
          message: state.message,
          filename: state.filename,
          fileSizeBytes: state.fileSizeBytes,
          downloadUrl: state.status === "done" ? `/api/snapwc/file/${state.id}` : null,
          error: state.error,
        };
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        } catch {
          clearInterval(hb);
          close();
          return;
        }
        if (state.status === "done" || state.status === "error" || state.status === "cancelled") {
          clearInterval(hb);
          close();
        }
      });

      req.signal.addEventListener("abort", () => {
        clearInterval(hb);
        close();
      });
    },
  });

  return new NextResponse(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
