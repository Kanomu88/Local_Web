import { NextRequest, NextResponse } from "next/server";
import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import { verifyCsrfRequest } from "@/lib/csrf";
import { parsePdfConfig } from "@/lib/pdf-config";
import { extractNotionPage } from "@/lib/notion-renderer";
import { buildPdfDocumentHtml } from "@/lib/content-renderer";
import { renderHtmlToPdf } from "@/lib/browser";
import { saveBatchArtifact } from "@/lib/batch-store";
import { extractNotionPageId, sanitizeFilename } from "@/lib/utils";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  if (!verifyCsrfRequest(req)) {
    return new NextResponse("CSRF token validation failed", {
      status: 403,
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
    });
  }

  let body: {
    urls?: string[];
    config?: unknown;
    outputFormat?: "zip" | "concatenatedPdf";
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const urls = Array.isArray(body.urls) ? body.urls.filter(Boolean).slice(0, 100) : [];
  if (urls.length === 0) {
    return NextResponse.json({ error: "No URLs provided for batch rendering" }, { status: 400 });
  }

  const config = parsePdfConfig(body.config);
  const outputFormat = body.outputFormat === "concatenatedPdf" ? "concatenatedPdf" : "zip";
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (obj: Record<string, unknown>) => {
        controller.enqueue(encoder.encode(JSON.stringify(obj) + "\n"));
      };

      try {
        send({
          status: "info",
          message: `Starting batch render of ${urls.length} page(s) as ${
            outputFormat === "zip" ? "ZIP archive" : "Single merged PDF"
          }...`,
        });

        for (const url of urls) {
          send({ url, status: "queued" });
        }

        const renderedItems: Array<{ filename: string; bytes: Uint8Array }> = [];
        const usedNames = new Map<string, number>();

        for (const url of urls) {
          send({ url, status: "rendering" });
          try {
            const pageId = extractNotionPageId(url);
            if (!pageId) throw new Error("Invalid Notion URL");

            const extracted = await extractNotionPage(pageId, url);
            const html = buildPdfDocumentHtml(extracted.bodyHtml, config, extracted.title);
            const pdfBytes = await renderHtmlToPdf(html, config);

            const base = sanitizeFilename(extracted.title, `notion-${pageId.slice(0, 8)}`);
            const count = usedNames.get(base) || 0;
            usedNames.set(base, count + 1);
            const filename = count === 0 ? `${base}.pdf` : `${base}-${count + 1}.pdf`;

            renderedItems.push({ filename, bytes: pdfBytes });
            send({
              url,
              status: "rendered",
              title: extracted.title,
              filename,
            });
          } catch (err) {
            send({
              url,
              status: "failed",
              error: err instanceof Error ? err.message : "Render failed",
            });
          }
        }

        if (renderedItems.length === 0) {
          send({
            url: "batch-error",
            status: "error",
            message: "All URLs failed to render. No output file was generated.",
          });
          controller.close();
          return;
        }

        if (outputFormat === "zip") {
          send({ status: "info", message: `Packaging ${renderedItems.length} PDF(s) into ZIP...` });
          const zip = new JSZip();
          for (const item of renderedItems) {
            zip.file(item.filename, item.bytes);
          }
          const zipBytes = await zip.generateAsync({
            type: "uint8array",
            compression: "DEFLATE",
            compressionOptions: { level: 6 },
          });
          const zipId = saveBatchArtifact("zip", zipBytes);
          send({
            status: "complete",
            zipId,
            message: `Successfully packaged ${renderedItems.length} PDF(s). Starting ZIP download...`,
          });
        } else {
          send({
            status: "info",
            message: `Merging ${renderedItems.length} PDF(s) into a single document...`,
          });
          const mergedDoc = await PDFDocument.create();
          for (const item of renderedItems) {
            const srcDoc = await PDFDocument.load(item.bytes);
            const pages = await mergedDoc.copyPages(srcDoc, srcDoc.getPageIndices());
            for (const p of pages) mergedDoc.addPage(p);
          }
          const mergedBytes = await mergedDoc.save();
          const combinedPdfId = saveBatchArtifact("pdf", mergedBytes);
          send({
            status: "complete",
            combinedPdfId,
            message: `Successfully merged ${renderedItems.length} PDF(s). Starting PDF download...`,
          });
        }
      } catch (err) {
        send({
          url: "batch-error",
          status: "error",
          message: err instanceof Error ? err.message : "Batch rendering failed unexpectedly",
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
