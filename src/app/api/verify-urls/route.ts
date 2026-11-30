import { NextRequest, NextResponse } from "next/server";
import { verifyCsrfRequest } from "@/lib/csrf";
import { extractNotionPage } from "@/lib/notion-renderer";
import { extractNotionPageId } from "@/lib/utils";

export const runtime = "nodejs";
export const maxDuration = 120;

const MAX_URLS = 100;

export async function POST(req: NextRequest) {
  if (!verifyCsrfRequest(req)) {
    return new NextResponse("CSRF token validation failed", {
      status: 403,
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
    });
  }

  let body: { urls?: string[]; crawlUrl?: string };
  try {
    body = (await req.json()) as { urls?: string[]; crawlUrl?: string };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (obj: Record<string, unknown>) => {
        controller.enqueue(encoder.encode(JSON.stringify(obj) + "\n"));
      };

      try {
        if (body.crawlUrl) {
          const startUrl = body.crawlUrl.trim();
          const startId = extractNotionPageId(startUrl);
          if (!startId) {
            send({ status: "error", message: "Invalid starting Notion URL." });
            controller.close();
            return;
          }

          send({ status: "info", message: `Starting crawl from ${startUrl}...` });

          const visitedIds = new Set<string>([startId]);
          const queue: Array<{ url: string; pageId: string }> = [
            { url: startUrl, pageId: startId },
          ];

          while (queue.length > 0 && visitedIds.size <= MAX_URLS) {
            const current = queue.shift()!;
            send({ url: current.url, status: "crawling" });

            try {
              const extracted = await extractNotionPage(current.pageId, current.url);
              send({
                url: current.url,
                status: "verified",
                title: extracted.title,
                pageId: extracted.pageId,
              });

              let discovered = 0;
              for (const link of extracted.linkedUrls) {
                if (visitedIds.size >= MAX_URLS) break;
                const lid = extractNotionPageId(link);
                if (lid && !visitedIds.has(lid)) {
                  visitedIds.add(lid);
                  queue.push({ url: link, pageId: lid });
                  send({ url: link, status: "pending" });
                  discovered++;
                }
              }

              if (discovered > 0) {
                send({
                  status: "info",
                  message: `Discovered ${discovered} linked page(s) from "${extracted.title}"`,
                });
              }
            } catch (err) {
              send({
                url: current.url,
                status: "failed",
                error: err instanceof Error ? err.message : "Failed to verify page",
              });
            }
          }

          send({
            status: "info",
            message: `Crawl complete. Processed ${visitedIds.size} URL(s).`,
          });
        } else if (Array.isArray(body.urls) && body.urls.length > 0) {
          const uniqueUrls = Array.from(
            new Set(body.urls.map((u) => u.trim()).filter(Boolean))
          ).slice(0, MAX_URLS);

          send({
            status: "info",
            message: `Verifying ${uniqueUrls.length} Notion URL(s)...`,
          });

          for (const url of uniqueUrls) {
            send({ url, status: "pending" });
          }

          for (const url of uniqueUrls) {
            const pid = extractNotionPageId(url);
            if (!pid) {
              send({
                url,
                status: "failed",
                error: "Invalid Notion URL (missing 32-character page ID)",
              });
              continue;
            }
            send({ url, status: "verifying" });
            try {
              const extracted = await extractNotionPage(pid, url);
              send({
                url,
                status: "verified",
                title: extracted.title,
                pageId: extracted.pageId,
              });
            } catch (err) {
              send({
                url,
                status: "failed",
                error: err instanceof Error ? err.message : "Unable to load public Notion page",
              });
            }
          }

          send({ status: "info", message: "URL verification finished." });
        } else {
          send({ status: "error", message: "No URLs or crawlUrl provided." });
        }
      } catch (err) {
        send({
          status: "error",
          message: err instanceof Error ? err.message : "Unexpected verification error",
        });
      } finally {
        controller.close();
      }
    },
  });

  return new NextResponse(stream, {
    status: 200,
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
