import { NextRequest, NextResponse } from "next/server";
import { getYtJob, subscribeYtJob } from "@/lib/ytsave";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!getYtJob(id)) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    start(controller) {
      let closed = false;
      let unsubscribe: (() => void) | null = null;

      const close = () => {
        if (closed) return;
        closed = true;
        if (unsubscribe) unsubscribe();
        try {
          controller.close();
        } catch {
          // ignore
        }
      };

      const heartbeat = setInterval(() => {
        if (closed) {
          clearInterval(heartbeat);
          return;
        }
        try {
          controller.enqueue(encoder.encode(": keepalive\n\n"));
        } catch {
          clearInterval(heartbeat);
          close();
        }
      }, 15_000);

      unsubscribe = subscribeYtJob(id, (state) => {
        if (closed) return;
        const payload = {
          id: state.id,
          status: state.status,
          progress: state.progress,
          stepIndex: state.stepIndex,
          steps: state.steps,
          message: state.message,
          filename: state.filename,
          fileSizeBytes: state.fileSizeBytes,
          downloadUrl: state.status === "done" ? `/api/ytsave/file/${state.id}` : null,
          error: state.error,
        };
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        } catch {
          clearInterval(heartbeat);
          close();
          return;
        }
        if (state.status === "done" || state.status === "error" || state.status === "cancelled") {
          clearInterval(heartbeat);
          close();
        }
      });

      req.signal.addEventListener("abort", () => {
        clearInterval(heartbeat);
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
