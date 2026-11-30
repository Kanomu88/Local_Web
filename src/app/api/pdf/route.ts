import { NextRequest, NextResponse } from "next/server";
import { verifyCsrfRequest } from "@/lib/csrf";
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
  if (!verifyCsrfRequest(req)) {
    return new NextResponse("CSRF token validation failed", {
      status: 403,
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
    });
  }

  try {
    const sp = req.nextUrl.searchParams;
    let bodyJson: Record<string, unknown> = {};
    const ct = req.headers.get("content-type") || "";
    if (ct.includes("application/json")) {
      bodyJson = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    }

    const type = String(bodyJson.type || sp.get("type") || "notion");
    const pageIdParam = String(bodyJson.pageId || sp.get("pageId") || "");
    const fullUrlParam = String(bodyJson.url || sp.get("url") || "");
    const contentParam = String(bodyJson.content ?? sp.get("content") ?? "");
    const configRaw = bodyJson.config ?? sp.get("config");
    const config = parsePdfConfig(configRaw);

    let title = "PDF Render";
    let bodyHtml = "";
    let filename = "document.pdf";

    if (type === "markdown") {
      if (!contentParam.trim()) {
        return NextResponse.json(
          { error: "Missing markdown content", message: "Please provide markdown content." },
          { status: 400 }
        );
      }
      bodyHtml = renderMarkdownToBodyHtml(contentParam);
      title = "Markdown Document";
      filename = "markdown.pdf";
    } else if (type === "text") {
      if (!contentParam.trim()) {
        return NextResponse.json(
          { error: "Missing text content", message: "Please provide plain text content." },
          { status: 400 }
        );
      }
      bodyHtml = renderPlainTextToBodyHtml(contentParam);
      title = "Text Document";
      filename = "text.pdf";
    } else {
      const pageId = extractNotionPageId(fullUrlParam || pageIdParam);
      if (!pageId) {
        return NextResponse.json(
          {
            error: "Invalid Notion pageId",
            message: "Please provide a valid public Notion URL or 32-character Page ID.",
          },
          { status: 400 }
        );
      }
      const extracted = await extractNotionPage(pageId, fullUrlParam || undefined);
      title = extracted.title;
      bodyHtml = extracted.bodyHtml;
      filename = `notion-${sanitizeFilename(extracted.title, pageId)}.pdf`;
    }

    const html = buildPdfDocumentHtml(bodyHtml, config, title);
    const pdfBytes = await renderHtmlToPdf(html, config);
    const isPreview = Boolean(bodyJson.preview) || sp.get("preview") === "1";

    if (isPreview) {
      return new NextResponse(Buffer.from(pdfBytes), {
        status: 200,
        headers: {
          "Content-Type": "application/octet-stream",
          "Cache-Control": "no-store, must-revalidate",
          "X-PDF-Title": encodeURIComponent(title),
          "X-PDF-Filename": encodeURIComponent(filename),
        },
      });
    }

    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store, must-revalidate",
        "X-PDF-Title": encodeURIComponent(title),
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to generate PDF";
    const status = message.toLowerCase().includes("timed out") ? 504 : 500;
    return NextResponse.json(
      { error: "PDF Generation Failed", message },
      { status }
    );
  }
}
