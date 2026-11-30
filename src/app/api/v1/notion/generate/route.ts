import { NextRequest, NextResponse } from "next/server";
import { validateBearerToken, recordApiCall } from "@/lib/api-store";
import { parsePdfConfig } from "@/lib/pdf-config";
import { extractNotionPage } from "@/lib/notion-renderer";
import {
  buildPdfDocumentHtml,
  renderMarkdownToBodyHtml,
  renderPlainTextToBodyHtml,
} from "@/lib/content-renderer";
import { renderHtmlToPdf } from "@/lib/browser";
import { extractNotionPageId, sanitizeFilename } from "@/lib/utils";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const start = Date.now();
  const auth = validateBearerToken(req.headers.get("authorization"));

  if (!auth.valid || !auth.tokenRecord) {
    return NextResponse.json(
      {
        error: "unauthorized",
        message: "Missing or invalid Authorization header. Use: Authorization: Bearer <token>",
      },
      { status: 401 }
    );
  }

  if (auth.rateLimited) {
    return NextResponse.json(
      {
        error: "rate_limited",
        message: `Rate limit exceeded. Retry after ${auth.retryAfterSec} seconds.`,
      },
      {
        status: 429,
        headers: { "Retry-After": String(auth.retryAfterSec || 60) },
      }
    );
  }

  const tokenRecord = auth.tokenRecord;
  let sourceType = "notion";

  try {
    const body = (await req.json()) as {
      url?: string;
      pageId?: string;
      type?: "notion" | "markdown" | "text";
      content?: string;
      config?: unknown;
    };

    const config = parsePdfConfig(body.config);
    sourceType = body.type || (body.content && !body.url ? "markdown" : "notion");

    let title = "PDF Render";
    let bodyHtml = "";
    let filename = "document.pdf";

    if (sourceType === "markdown") {
      if (!body.content?.trim()) {
        throw new Error("Missing 'content' field for markdown generation.");
      }
      bodyHtml = renderMarkdownToBodyHtml(body.content);
      title = "Markdown Document";
      filename = "markdown.pdf";
    } else if (sourceType === "text") {
      if (!body.content?.trim()) {
        throw new Error("Missing 'content' field for text generation.");
      }
      bodyHtml = renderPlainTextToBodyHtml(body.content);
      title = "Text Document";
      filename = "text.pdf";
    } else {
      const target = body.url || body.pageId || "";
      const pageId = extractNotionPageId(target);
      if (!pageId) {
        throw new Error("Invalid or missing 'url' / 'pageId' for Notion page.");
      }
      const extracted = await extractNotionPage(pageId, body.url);
      title = extracted.title;
      bodyHtml = extracted.bodyHtml;
      filename = `notion-${sanitizeFilename(extracted.title, pageId)}.pdf`;
    }

    const html = buildPdfDocumentHtml(bodyHtml, config, title);
    const pdfBytes = await renderHtmlToPdf(html, config);
    const durationMs = Date.now() - start;

    recordApiCall({
      token_id: tokenRecord.id,
      token_name: tokenRecord.name,
      success: true,
      duration_ms: durationMs,
      file_size_bytes: pdfBytes.byteLength,
      error_type: null,
      source_type: sourceType,
    });

    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    const durationMs = Date.now() - start;
    const msg = err instanceof Error ? err.message : "PDF generation failed";

    recordApiCall({
      token_id: tokenRecord.id,
      token_name: tokenRecord.name,
      success: false,
      duration_ms: durationMs,
      file_size_bytes: 0,
      error_type: msg.slice(0, 120),
      source_type: sourceType,
    });

    return NextResponse.json(
      { error: "generation_failed", message: msg },
      { status: msg.toLowerCase().includes("invalid") || msg.toLowerCase().includes("missing") ? 400 : 500 }
    );
  }
}
