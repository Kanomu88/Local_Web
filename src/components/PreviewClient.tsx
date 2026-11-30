"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useSearchParams } from "next/navigation";
import {
  Download,
  RefreshCw,
  AlertCircle,
  Clock,
  Minus,
  Plus,
} from "lucide-react";
import { parsePdfConfig } from "@/lib/pdf-config";
import { getCookieClient } from "@/lib/utils";
import { Sidebar } from "./Sidebar";
import { PdfCanvasViewer } from "./PdfCanvasViewer";

export function PreviewClient() {
  const searchParams = useSearchParams();
  const pageId = searchParams.get("pageId") || "";
  const fullUrl = searchParams.get("url") || "";
  const configParam = searchParams.get("config");
  const docType = (searchParams.get("type") || "notion") as "notion" | "markdown" | "text";
  const contentParam = searchParams.get("content");
  const sourceParam = searchParams.get("source");

  const config = parsePdfConfig(configParam);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [numPages, setNumPages] = useState<number | null>(null);
  const [scale, setScale] = useState(1);
  const [maxWidth, setMaxWidth] = useState(800);
  const [resolvedTitle, setResolvedTitle] = useState<string | null>(null);

  const pdfUrlRef = useRef<string | null>(null);

  const updateWidth = useCallback(() => {
    const avail = window.innerWidth >= 768 ? window.innerWidth - 368 : window.innerWidth - 48;
    setMaxWidth(Math.max(300, Math.min(820, avail)));
  }, []);

  useEffect(() => {
    updateWidth();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onResize = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(updateWidth, 100);
    };
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      if (timer) clearTimeout(timer);
    };
  }, [updateWidth]);

  const generatePdf = useCallback(async () => {
    let resolvedContent = contentParam || "";
    if (!resolvedContent && (docType === "markdown" || docType === "text")) {
      try {
        resolvedContent = sessionStorage.getItem("pdftion_preview_content") || "";
      } catch {
        // ignore
      }
    }

    if (docType === "notion" && !pageId && !fullUrl) {
      setError("No Notion page ID provided.");
      return;
    }
    if ((docType === "markdown" || docType === "text") && !resolvedContent.trim()) {
      setError("No content provided. Please go back to the home page and enter content.");
      return;
    }

    let csrf = getCookieClient("csrf-token");
    if (!csrf) {
      // Touch root once to ensure CSRF cookie is minted
      await fetch("/", { method: "HEAD" }).catch(() => {});
      csrf = getCookieClient("csrf-token");
    }

    try {
      setLoading(true);
      setError(null);
      setNumPages(null);

      const url = new URL("/api/pdf", window.location.origin);
      url.searchParams.set("preview", "1");
      url.searchParams.set("t", Date.now().toString());

      const res = await fetch(url.toString(), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(csrf ? { "X-CSRF-Token": csrf } : {}),
        },
        body: JSON.stringify({
          type: docType,
          pageId: docType === "notion" ? pageId : undefined,
          url: docType === "notion" ? fullUrl : undefined,
          content: docType !== "notion" ? resolvedContent : undefined,
          config,
          preview: true,
        }),
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({
          error: `HTTP error! status: ${res.status}`,
          message: res.statusText,
        }));
        throw new Error(
          errJson.message || errJson.details || errJson.error || `Failed to generate PDF (Status: ${res.status})`
        );
      }

      const hdrTitle = res.headers.get("X-PDF-Title");
      if (hdrTitle) setResolvedTitle(decodeURIComponent(hdrTitle));

      const arrayBuf = await res.arrayBuffer();
      if (arrayBuf.byteLength === 0) {
        throw new Error("Server returned an empty PDF response.");
      }
      const blob = new Blob([arrayBuf], { type: "application/pdf" });
      if (pdfUrlRef.current) {
        window.URL.revokeObjectURL(pdfUrlRef.current);
      }
      const nextUrl = window.URL.createObjectURL(blob);
      pdfUrlRef.current = nextUrl;
      setPdfUrl(nextUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate PDF");
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageId, fullUrl, configParam, docType, contentParam, sourceParam]);

  useEffect(() => {
    generatePdf();
  }, [generatePdf]);

  useEffect(() => {
    return () => {
      if (pdfUrlRef.current) {
        window.URL.revokeObjectURL(pdfUrlRef.current);
      }
    };
  }, []);

  const handleDownload = () => {
    if (!pdfUrl) return;
    const a = document.createElement("a");
    a.href = pdfUrl;
    let filename = "document.pdf";
    if (docType === "notion" && pageId) {
      filename = resolvedTitle
        ? `${resolvedTitle.replace(/[<>:"/\\|?*]+/g, "").slice(0, 60)}.pdf`
        : `notion-${pageId}.pdf`;
    } else if (docType === "markdown") {
      filename = "markdown-document.pdf";
    } else if (docType === "text") {
      filename = "text-document.pdf";
    }
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div className="flex flex-1 h-screen overflow-hidden bg-gray-50">
      <Sidebar config={config} showLogo />

      <main className="flex-1 overflow-hidden bg-gray-100 h-screen relative flex flex-col">
        {/* Floating Pill Toolbar */}
        <div className="sticky top-4 z-40 mx-auto w-fit pt-4">
          <div className="flex items-center gap-2 bg-white rounded-full shadow-lg border-2 border-black px-4 py-2">
            <div className="flex items-center gap-1 pr-3 border-r border-gray-200">
              <button
                type="button"
                onClick={() => setScale((s) => Math.max(0.5, Number((s - 0.1).toFixed(2))))}
                className="p-1.5 rounded-full hover:bg-gray-100"
                title="Zoom Out"
              >
                <Minus className="w-4 h-4 text-gray-700" />
              </button>
              <button
                type="button"
                onClick={() => setScale(1)}
                className="text-sm font-mono text-gray-700 hover:bg-gray-100 px-2 py-1 rounded-full min-w-[3.2rem]"
              >
                {Math.round(scale * 100)}%
              </button>
              <button
                type="button"
                onClick={() => setScale((s) => Math.min(2, Number((s + 0.1).toFixed(2))))}
                className="p-1.5 rounded-full hover:bg-gray-100"
                title="Zoom In"
              >
                <Plus className="w-4 h-4 text-gray-700" />
              </button>
            </div>

            {pdfUrl && !loading ? (
              <>
                <button
                  type="button"
                  onClick={handleDownload}
                  className="flex items-center gap-2 px-2.5 py-1 text-blue-600 rounded-full hover:bg-blue-50 font-semibold text-sm"
                  title="Download PDF"
                >
                  <Download className="w-4 h-4" />
                  <span>Download PDF</span>
                </button>
                {numPages !== null && (
                  <span className="ml-1 px-2.5 py-0.5 rounded-full bg-gray-100 text-xs font-mono text-gray-700 border border-gray-300">
                    {numPages} page{numPages > 1 ? "s" : ""}
                  </span>
                )}
              </>
            ) : (
              <em className="text-sm text-gray-500 px-2">Generating...</em>
            )}
          </div>
        </div>

        {/* Content Area */}
        <div className="flex-1 overflow-y-auto px-6 pb-24">
          {loading ? (
            <div className="flex items-center justify-center h-[60vh]">
              <div className="text-center">
                <div className="animate-spin rounded-full h-10 w-10 border-b-4 border-blue-600 mx-auto" />
                <p className="mt-4 text-sm font-mono text-gray-700">
                  Rendering PDF via local Headless Chrome...
                </p>
              </div>
            </div>
          ) : error ? (
            <div className="flex items-center justify-center min-h-[420px] px-4 pt-12">
              <div className="max-w-md w-full bg-white rounded-2xl shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] border-4 border-black p-8 text-center">
                <div className="mx-auto w-16 h-16 rounded-full bg-red-50 flex items-center justify-center mb-5 border-2 border-red-200">
                  {error.toLowerCase().includes("timed out") ? (
                    <Clock className="w-8 h-8 text-red-500" />
                  ) : (
                    <AlertCircle className="w-8 h-8 text-red-500" />
                  )}
                </div>
                <h3 className="text-xl font-bold font-mono text-gray-900 mb-2">
                  {error.toLowerCase().includes("timed out")
                    ? "Generation Timed Out"
                    : "PDF Generation Failed"}
                </h3>
                <p className="text-gray-600 text-sm mb-6 leading-relaxed">{error}</p>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    generatePdf();
                  }}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-black text-white rounded-full font-medium hover:bg-gray-800 transition-colors"
                >
                  <RefreshCw className="w-4 h-4" />
                  Try Again
                </button>
              </div>
            </div>
          ) : pdfUrl ? (
            <PdfCanvasViewer
              fileUrl={pdfUrl}
              scale={scale}
              maxWidth={maxWidth}
              onLoadSuccess={(n) => setNumPages(n)}
              onLoadError={(msg) => setError(`Failed to display PDF: ${msg}`)}
            />
          ) : null}
        </div>
      </main>
    </div>
  );
}
