"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Archive,
  CheckCircle2,
  XCircle,
  FileClock,
  FileDown,
  FileText,
  Loader2,
  Download,
  Minus,
  Plus,
  RefreshCw,
  AlertCircle,
} from "lucide-react";
import { DEFAULT_PDF_CONFIG, PdfConfig } from "@/lib/pdf-config";
import { extractNotionPageId, getCookieClient } from "@/lib/utils";
import { AnnouncementBanner } from "./AnnouncementBanner";
import { Header } from "./Header";
import { Footer } from "./Footer";
import { Sidebar } from "./Sidebar";
import { SidebarLogo } from "./SidebarLogo";
import { PdfCanvasViewer } from "./PdfCanvasViewer";

type Step = "input" | "verifying" | "verified" | "rendering";
type InputMode = "multiple" | "crawl";
type OutputFormat = "zip" | "concatenatedPdf";

interface UrlItemStatus {
  url: string;
  status:
    | "pending"
    | "verifying"
    | "crawling"
    | "verified"
    | "queued"
    | "rendering"
    | "rendered"
    | "failed";
  title?: string;
  filename?: string;
  error?: string;
}

function SingleBatchPreview({ url, config }: { url: string; config: PdfConfig }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [numPages, setNumPages] = useState<number | null>(null);
  const [scale, setScale] = useState(1);
  const [maxWidth, setMaxWidth] = useState(720);
  const pdfUrlRef = useRef<string | null>(null);

  useEffect(() => {
    const update = () => {
      setMaxWidth(Math.max(300, Math.min(760, window.innerWidth - 700)));
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  const renderSingle = useCallback(async () => {
    const pageId = extractNotionPageId(url);
    if (!pageId) {
      setError("Could not extract 32-char Notion Page ID from URL");
      return;
    }
    const csrf = getCookieClient("csrf-token");
    try {
      setLoading(true);
      setError(null);
      setNumPages(null);
      const res = await fetch(`/api/pdf?preview=1&t=${Date.now()}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(csrf ? { "X-CSRF-Token": csrf } : {}),
        },
        body: JSON.stringify({ type: "notion", pageId, url, config, preview: true }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.message || j.error || `Status ${res.status}`);
      }
      const arrayBuf = await res.arrayBuffer();
      const blob = new Blob([arrayBuf], { type: "application/pdf" });
      if (pdfUrlRef.current) window.URL.revokeObjectURL(pdfUrlRef.current);
      const next = window.URL.createObjectURL(blob);
      pdfUrlRef.current = next;
      setPdfUrl(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to generate PDF");
    } finally {
      setLoading(false);
    }
  }, [url, config]);

  useEffect(() => {
    renderSingle();
    return () => {
      if (pdfUrlRef.current) window.URL.revokeObjectURL(pdfUrlRef.current);
    };
  }, [renderSingle]);

  return (
    <main className="flex-1 overflow-y-auto bg-gray-100 relative h-screen">
      <div className="sticky top-4 z-30 mx-auto w-fit pt-4">
        <div className="flex items-center gap-2 bg-white rounded-full shadow-lg border-2 border-black px-4 py-2">
          <div className="flex items-center gap-1 pr-3 border-r border-gray-200">
            <button
              type="button"
              onClick={() => setScale((s) => Math.max(0.5, Number((s - 0.1).toFixed(2))))}
              className="p-1.5 rounded-full hover:bg-gray-100"
            >
              <Minus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setScale(1)}
              className="text-sm font-mono px-2 min-w-[3rem]"
            >
              {Math.round(scale * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setScale((s) => Math.min(2, Number((s + 0.1).toFixed(2))))}
              className="p-1.5 rounded-full hover:bg-gray-100"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
          {pdfUrl && !loading ? (
            <>
              <button
                type="button"
                onClick={() => {
                  const a = document.createElement("a");
                  a.href = pdfUrl;
                  a.download = `notion-${extractNotionPageId(url) || "page"}.pdf`;
                  document.body.appendChild(a);
                  a.click();
                  document.body.removeChild(a);
                }}
                className="flex items-center gap-1.5 text-sm font-semibold text-blue-600 px-2 hover:underline"
              >
                <Download className="w-4 h-4" /> Download PDF
              </button>
              {numPages !== null && (
                <span className="px-2 py-0.5 rounded-full bg-gray-100 text-xs font-mono border border-gray-300">
                  {numPages} page{numPages > 1 ? "s" : ""}
                </span>
              )}
            </>
          ) : (
            <em className="text-sm text-gray-500">Generating...</em>
          )}
        </div>
      </div>

      <div className="px-6 pb-16">
        {loading ? (
          <div className="flex flex-col items-center justify-center h-[60vh] text-gray-500">
            <Loader2 className="w-10 h-10 animate-spin mb-3 text-blue-600" />
            <p className="font-mono text-sm">Generating PDF preview...</p>
          </div>
        ) : error ? (
          <div className="flex items-center justify-center min-h-[420px]">
            <div className="max-w-md w-full bg-white border-4 border-black shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] rounded-xl p-6 text-center">
              <AlertCircle className="w-10 h-10 text-red-500 mx-auto mb-3" />
              <h3 className="font-bold font-mono text-lg mb-2">PDF Generation Failed</h3>
              <p className="text-sm text-gray-600 mb-5">{error}</p>
              <button
                type="button"
                onClick={renderSingle}
                className="inline-flex items-center gap-2 px-4 py-2 bg-black text-white rounded-full text-sm font-medium"
              >
                <RefreshCw className="w-4 h-4" /> Try Again
              </button>
            </div>
          </div>
        ) : pdfUrl ? (
          <PdfCanvasViewer
            fileUrl={pdfUrl}
            scale={scale}
            maxWidth={maxWidth}
            onLoadSuccess={setNumPages}
            onLoadError={setError}
          />
        ) : null}
      </div>
    </main>
  );
}

export function BatchProcessor() {
  const [inputMode, setInputMode] = useState<InputMode>("multiple");
  const [urlsText, setUrlsText] = useState("");
  const [crawlUrl, setCrawlUrl] = useState("");
  const [verifyMap, setVerifyMap] = useState<Map<string, UrlItemStatus>>(new Map());
  const [renderMap, setRenderMap] = useState<Map<string, UrlItemStatus>>(new Map());
  const [logs, setLogs] = useState<string[]>([]);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [verifyDone, setVerifyDone] = useState(false);
  const [isRendering, setIsRendering] = useState(false);
  const [renderDone, setRenderDone] = useState(false);
  const [selectedUrl, setSelectedUrl] = useState<string | null>(null);
  const [config, setConfig] = useState<PdfConfig>(DEFAULT_PDF_CONFIG);
  const [step, setStep] = useState<Step>("input");
  const [outputFormat, setOutputFormat] = useState<OutputFormat>("zip");

  const resetAll = () => {
    setVerifyMap(new Map());
    setRenderMap(new Map());
    setLogs([]);
    setGlobalError(null);
    setIsVerifying(false);
    setVerifyDone(false);
    setIsRendering(false);
    setRenderDone(false);
    setSelectedUrl(null);
    setStep("input");
    setUrlsText("");
    setCrawlUrl("");
  };

  const startVerify = useCallback(async () => {
    if (isVerifying) return;
    let payload: { urls?: string[]; crawlUrl?: string } = {};
    if (inputMode === "multiple") {
      const list = urlsText
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean);
      if (list.length === 0) {
        alert("Please enter at least one Notion URL.");
        return;
      }
      payload = { urls: list };
    } else {
      if (!crawlUrl.trim()) {
        alert("Please enter a starting Notion URL to crawl.");
        return;
      }
      payload = { crawlUrl: crawlUrl.trim() };
    }

    setVerifyMap(new Map());
    setLogs([]);
    setGlobalError(null);
    setVerifyDone(false);
    setIsVerifying(true);
    setStep("verifying");

    const csrf = getCookieClient("csrf-token");
    if (!csrf) {
      setGlobalError("Security token missing. Please refresh the page.");
      setIsVerifying(false);
      return;
    }

    try {
      const res = await fetch("/api/verify-urls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrf,
        },
        body: JSON.stringify(payload),
      });

      if (!res.ok || !res.body) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `Verification failed: ${res.status}`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          setVerifyDone(true);
          break;
        }
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          if (!line.trim()) continue;
          try {
            const msg = JSON.parse(line);
            if (msg.status === "info") {
              setLogs((prev) => [...prev, msg.message]);
            } else if (msg.status === "error") {
              setGlobalError(msg.message);
            } else if (msg.url && msg.status) {
              setVerifyMap((prev) => {
                const next = new Map(prev);
                next.set(msg.url, msg);
                return next;
              });
            }
          } catch {
            // ignore malformed line
          }
        }
      }
    } catch (e) {
      setGlobalError(e instanceof Error ? e.message : "Verification error");
      setVerifyDone(true);
    } finally {
      setIsVerifying(false);
    }
  }, [inputMode, urlsText, crawlUrl, isVerifying]);

  const startBatchRender = useCallback(async () => {
    if (isRendering) return;
    const verifiedUrls = Array.from(verifyMap.values())
      .filter((v) => v.status === "verified")
      .map((v) => v.url);
    if (verifiedUrls.length === 0) {
      alert("No verified URLs to render.");
      return;
    }

    setRenderMap(new Map());
    setLogs([]);
    setGlobalError(null);
    setRenderDone(false);
    setIsRendering(true);
    setStep("rendering");

    const csrf = getCookieClient("csrf-token");
    if (!csrf) {
      setGlobalError("Security token missing. Please refresh the page.");
      setIsRendering(false);
      return;
    }

    try {
      const res = await fetch("/api/batch-render-stream", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrf,
        },
        body: JSON.stringify({
          urls: verifiedUrls,
          config: JSON.stringify(config),
          outputFormat,
        }),
      });

      if (!res.ok || !res.body) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `Batch render failed: ${res.status}`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let gotComplete = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          setRenderDone(true);
          if (!gotComplete) {
            setGlobalError((prev) => prev || "Stream ended before completion.");
          }
          break;
        }
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          if (!line.trim()) continue;
          try {
            const msg = JSON.parse(line);
            if (msg.status === "complete") {
              gotComplete = true;
              setRenderDone(true);
              setIsRendering(false);
              if (msg.zipId) {
                setLogs((prev) => [...prev, msg.message || "Preparing ZIP download..."]);
                window.location.href = `/api/download-batch/${msg.zipId}`;
              } else if (msg.combinedPdfId) {
                setLogs((prev) => [...prev, msg.message || "Preparing merged PDF download..."]);
                window.location.href = `/api/download-batch-pdf/${msg.combinedPdfId}`;
              }
              return;
            }
            if (msg.status === "info") {
              setLogs((prev) => [...prev, msg.message || ""]);
            } else if (msg.status === "error" && msg.url === "batch-error") {
              setGlobalError(msg.message || "Batch error occurred.");
              setRenderDone(true);
            } else if (msg.url && msg.status) {
              setRenderMap((prev) => {
                const next = new Map(prev);
                next.set(msg.url, msg);
                return next;
              });
            }
          } catch {
            // ignore
          }
        }
      }
    } catch (e) {
      setGlobalError(e instanceof Error ? e.message : "Batch rendering failed");
      setRenderDone(true);
    } finally {
      setIsRendering(false);
    }
  }, [verifyMap, config, outputFormat, isRendering]);

  if (step === "input") {
    return (
      <div className="flex flex-col min-h-screen bg-gray-50">
        <AnnouncementBanner />
        <Header showBackToApp />
        <main className="flex-grow flex flex-col items-center justify-center py-12 px-4 sm:px-6 lg:px-8">
          <div className="max-w-3xl w-full text-center mb-10">
            <h1 className="text-4xl sm:text-5xl font-bold mb-4 font-mono">
              Batch PDF Generation <span className="text-purple-600">Pro</span>
            </h1>
            <p className="text-lg sm:text-xl text-gray-600">
              Convert multiple Notion pages into PDFs at once. Paste a list of URLs or crawl a
              starting Notion page for linked sub-pages.
            </p>
          </div>

          <div className="w-full max-w-2xl border-4 border-black shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] bg-white p-6">
            <div className="flex flex-col gap-6">
              <div className="flex space-x-4">
                <button
                  type="button"
                  onClick={() => setInputMode("multiple")}
                  className={`flex-1 py-3 px-4 border-2 border-black font-semibold font-mono text-sm transition-all ${
                    inputMode === "multiple"
                      ? "bg-blue-100 text-blue-800 shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]"
                      : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                  }`}
                >
                  Paste Multiple URLs
                </button>
                <button
                  type="button"
                  onClick={() => setInputMode("crawl")}
                  className={`flex-1 py-3 px-4 border-2 border-black font-semibold font-mono text-sm transition-all ${
                    inputMode === "crawl"
                      ? "bg-green-100 text-green-800 shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]"
                      : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                  }`}
                >
                  Crawl Single Page
                </button>
              </div>

              {inputMode === "multiple" ? (
                <div>
                  <label
                    htmlFor="urlInput"
                    className="block text-sm font-semibold text-gray-700 mb-1.5"
                  >
                    Paste Notion URLs (one per line):
                  </label>
                  <textarea
                    id="urlInput"
                    value={urlsText}
                    onChange={(e) => setUrlsText(e.target.value)}
                    rows={8}
                    placeholder={
                      "https://your-space.notion.site/Page-One-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\nhttps://your-space.notion.site/Page-Two-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
                    }
                    className="w-full p-3 border-4 border-black font-mono text-sm shadow-[2px_2px_0px_0px_rgba(0,0,0,0.5)] focus:outline-none"
                  />
                </div>
              ) : (
                <div>
                  <label
                    htmlFor="urlToCrawl"
                    className="block text-sm font-semibold text-gray-700 mb-1.5"
                  >
                    Notion Page URL to Crawl:
                  </label>
                  <input
                    id="urlToCrawl"
                    type="text"
                    value={crawlUrl}
                    onChange={(e) => setCrawlUrl(e.target.value)}
                    placeholder="https://your-space.notion.site/Your-Starting-Page-123..."
                    className="w-full p-3 border-4 border-black font-mono text-sm shadow-[2px_2px_0px_0px_rgba(0,0,0,0.5)] focus:outline-none"
                  />
                  <p className="mt-3 text-xs text-gray-700 bg-green-50 p-3 border-2 border-green-200">
                    Automatically discovers and verifies all public Notion pages linked from this
                    starting page (up to 100 URLs).
                  </p>
                </div>
              )}

              <button
                type="button"
                onClick={startVerify}
                disabled={isVerifying}
                className="btn-brutalist w-full h-12 text-base font-mono"
              >
                {isVerifying ? (
                  <>
                    <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Processing...
                  </>
                ) : (
                  <>
                    Verify URLs <ArrowRight className="ml-2 h-5 w-5" />
                  </>
                )}
              </button>
            </div>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  const renderProgressStep = (
    title: string,
    stepType: "verifying" | "rendering",
    map: Map<string, UrlItemStatus>,
    busy: boolean,
    done: boolean,
    onProceed?: () => void
  ) => {
    const items = Array.from(map.values());
    const total = items.length || 1;
    const processed = items.filter((it) =>
      stepType === "verifying"
        ? it.status === "verified" || it.status === "failed"
        : it.status === "rendered" || it.status === "failed"
    ).length;
    const pct = Math.round((processed / total) * 100);

    const badgeColor = (st: UrlItemStatus["status"]) => {
      switch (st) {
        case "verifying":
        case "crawling":
          return "bg-blue-100 text-blue-800";
        case "queued":
          return "bg-yellow-100 text-yellow-800";
        case "rendering":
          return "bg-purple-100 text-purple-800";
        case "verified":
        case "rendered":
          return "bg-green-100 text-green-800";
        case "failed":
          return "bg-red-100 text-red-800";
        default:
          return "bg-gray-100 text-gray-600";
      }
    };

    return (
      <div className="flex flex-1 h-screen bg-gray-50">
        <div className="w-80 bg-white border-r-4 border-black flex flex-col h-screen shrink-0">
          <SidebarLogo subtitle="Batch PDF Generation" />
          <div className="space-y-2 px-6 py-3">
            <p className="text-lg font-bold text-gray-900 font-mono text-center">{title}</p>
            <div className="w-full bg-gray-200 border-2 border-black h-4">
              <div
                className={`${
                  stepType === "verifying" ? "bg-blue-600" : "bg-purple-600"
                } h-full transition-all duration-300`}
                style={{ width: `${pct}%` }}
              />
            </div>
            <p className="text-xs text-gray-600 text-center font-mono">
              {processed} / {items.length} URLs processed ({pct}%)
            </p>
          </div>

          <div className="flex-1 overflow-y-auto bg-gray-50 border-y-2 border-gray-200 p-3 space-y-1.5 text-xs font-mono">
            {logs.length === 0 && !globalError && (
              <p className="text-gray-400 italic">Waiting for stream...</p>
            )}
            {logs.map((line, i) => (
              <p key={i} className="text-gray-700 break-words">
                &gt; {line}
              </p>
            ))}
            {globalError && (
              <p className="text-red-600 font-semibold break-words">&gt; Error: {globalError}</p>
            )}
          </div>

          <div className="flex flex-col gap-3 p-5">
            <button
              type="button"
              onClick={resetAll}
              disabled={busy}
              className="inline-flex items-center justify-center px-3 py-2 text-sm font-mono font-semibold border-2 border-black shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] bg-white hover:bg-gray-50 disabled:opacity-50"
            >
              <ArrowLeft className="w-4 h-4 mr-2" />
              {stepType === "verifying" ? "Cancel / Go Back" : "Start Over"}
            </button>

            {stepType === "verifying" && onProceed && (
              <button
                type="button"
                onClick={onProceed}
                disabled={!done || busy || items.filter((i) => i.status === "verified").length === 0}
                className="inline-flex items-center justify-center px-3 py-2 text-sm font-mono font-bold bg-green-600 hover:bg-green-700 text-white border-2 border-black shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] disabled:opacity-50"
              >
                Preview Batch Render <ArrowRight className="ml-2 w-4 h-4" />
              </button>
            )}

            {stepType === "rendering" && done && (
              <div
                className={`text-center p-2 text-sm font-medium border-2 border-black ${
                  globalError ? "bg-red-100 text-red-700" : "bg-green-100 text-green-700"
                }`}
              >
                {globalError ? "Rendering failed." : "Download started!"}
              </div>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          <h3 className="text-lg font-bold font-mono text-gray-800 mb-4">Processing Status</h3>
          <ul className="divide-y-2 divide-black border-4 border-black bg-white shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]">
            {items.length === 0 && (
              <li className="px-4 py-10 text-center text-gray-500 italic">Waiting for URLs...</li>
            )}
            {items.map((item) => (
              <li
                key={item.url}
                className="px-4 py-3 flex items-center gap-3 bg-white hover:bg-gray-50"
              >
                {(item.status === "pending" || item.status === "queued") && (
                  <FileClock className="h-5 w-5 text-yellow-600 shrink-0" />
                )}
                {(item.status === "verifying" ||
                  item.status === "crawling" ||
                  item.status === "rendering") && (
                  <Loader2 className="h-5 w-5 text-purple-600 animate-spin shrink-0" />
                )}
                {(item.status === "verified" || item.status === "rendered") && (
                  <CheckCircle2 className="h-5 w-5 text-green-600 shrink-0" />
                )}
                {item.status === "failed" && <XCircle className="h-5 w-5 text-red-500 shrink-0" />}

                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-gray-900 truncate">
                    {item.title || item.url}
                  </p>
                  <p className="text-xs text-gray-500 truncate font-mono">{item.url}</p>
                  {item.filename && (
                    <p className="text-xs text-green-700 font-mono">File: {item.filename}</p>
                  )}
                  {item.error && <p className="text-xs text-red-600 mt-1">Error: {item.error}</p>}
                </div>

                <span
                  className={`text-xs font-bold font-mono px-2.5 py-0.5 border-2 border-black shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] ${badgeColor(
                    item.status
                  )}`}
                >
                  {item.status}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    );
  };

  if (step === "verifying") {
    return renderProgressStep("Verifying URLs", "verifying", verifyMap, isVerifying, verifyDone, () => {
      setStep("verified");
      const firstOk = Array.from(verifyMap.values()).find((v) => v.status === "verified");
      setSelectedUrl(firstOk ? firstOk.url : Array.from(verifyMap.keys())[0] || null);
    });
  }

  if (step === "verified") {
    const items = Array.from(verifyMap.values()).filter(
      (v) => v.status === "verified" || v.status === "failed"
    );
    const verifiedCount = items.filter((v) => v.status === "verified").length;

    return (
      <div className="flex flex-1 h-screen bg-gray-50 overflow-hidden">
        <div className="w-80 bg-white border-r-4 border-black flex flex-col h-screen shrink-0">
          <div className="p-4 border-b-2 border-black">
            <SidebarLogo subtitle="Batch PDF Generation" />
            <button
              type="button"
              onClick={resetAll}
              className="mt-2 w-full inline-flex items-center justify-center px-3 py-2 text-xs font-mono font-semibold border-2 border-black shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] bg-white hover:bg-gray-50"
            >
              <ArrowLeft className="w-4 h-4 mr-2" /> Back to Input
            </button>
          </div>

          <div className="flex-1 overflow-y-auto border-b-2 border-black">
            <h3 className="text-xs font-bold font-mono uppercase tracking-wider text-gray-600 px-4 py-2.5 bg-gray-50 border-b-2 border-black">
              Verified URLs ({verifiedCount})
            </h3>
            <ul className="divide-y divide-gray-100">
              {items.map((item) => (
                <li
                  key={item.url}
                  onClick={() => setSelectedUrl(item.url)}
                  className={`px-4 py-3 cursor-pointer flex items-center gap-3 transition-colors ${
                    selectedUrl === item.url
                      ? "bg-blue-50 border-l-4 border-blue-600 font-semibold"
                      : "hover:bg-gray-50"
                  }`}
                >
                  {item.status === "verified" ? (
                    <CheckCircle2 className="h-5 w-5 text-green-600 shrink-0" />
                  ) : (
                    <XCircle className="h-5 w-5 text-red-400 shrink-0" />
                  )}
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-gray-900 truncate">{item.title || item.url}</p>
                    <p className="text-xs text-gray-500 truncate font-mono">{item.url}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <div className="px-4 pt-4 pb-2 border-t-2 border-black">
            <label className="block text-xs font-bold font-mono uppercase text-gray-700 mb-2">
              Output Format:
            </label>
            <div className="flex space-x-2">
              <button
                type="button"
                onClick={() => setOutputFormat("zip")}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-2 border-2 border-black font-semibold text-xs font-mono ${
                  outputFormat === "zip"
                    ? "bg-blue-100 text-blue-800 shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]"
                    : "bg-gray-100 text-gray-600"
                }`}
              >
                <Archive className="w-4 h-4" /> ZIP Archive
              </button>
              <button
                type="button"
                onClick={() => setOutputFormat("concatenatedPdf")}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-2 border-2 border-black font-semibold text-xs font-mono ${
                  outputFormat === "concatenatedPdf"
                    ? "bg-green-100 text-green-800 shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]"
                    : "bg-gray-100 text-gray-600"
                }`}
              >
                <FileText className="w-4 h-4" /> Single PDF
              </button>
            </div>
          </div>

          <div className="p-4 bg-gray-50 border-t-2 border-black">
            <button
              type="button"
              onClick={startBatchRender}
              disabled={isRendering || verifiedCount === 0}
              className="btn-brutalist w-full h-11 text-xs font-mono"
            >
              <FileDown className="mr-2 h-4 w-4" />
              {outputFormat === "zip" ? "Render & Download ZIP" : "Render & Download PDF"}
            </button>
          </div>
        </div>

        <div className="flex-1 flex min-h-0">
          <Sidebar config={config} onConfigChange={setConfig} />
          {selectedUrl ? (
            <SingleBatchPreview url={selectedUrl} config={config} />
          ) : (
            <div className="flex-1 flex items-center justify-center bg-gray-100 p-8 text-center">
              <p className="text-lg text-gray-600 font-mono">
                Select a verified URL from the list to configure and preview.
              </p>
            </div>
          )}
        </div>
      </div>
    );
  }

  return renderProgressStep("Rendering PDFs", "rendering", renderMap, isRendering, renderDone);
}
