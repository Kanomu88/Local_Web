"use client";

import { useEffect, useRef, useState } from "react";

interface PdfCanvasViewerProps {
  fileUrl: string;
  scale: number;
  maxWidth: number;
  onLoadSuccess?: (numPages: number) => void;
  onLoadError?: (message: string) => void;
}

export function PdfCanvasViewer({
  fileUrl,
  scale,
  maxWidth,
  onLoadSuccess,
  onLoadError,
}: PdfCanvasViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [rendering, setRendering] = useState(true);
  const [pageCount, setPageCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let pdfDoc: any = null;

    async function renderPdf() {
      setRendering(true);
      try {
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

        const loadingTask = pdfjs.getDocument(fileUrl);
        pdfDoc = await loadingTask.promise;
        if (cancelled) return;

        const total = pdfDoc.numPages as number;
        setPageCount(total);
        onLoadSuccess?.(total);

        const container = containerRef.current;
        if (!container) return;
        container.innerHTML = "";

        const dpr = Math.min(window.devicePixelRatio || 1, 2.5);

        for (let pageNum = 1; pageNum <= total; pageNum++) {
          if (cancelled) return;
          const page = await pdfDoc.getPage(pageNum);
          const unscaledViewport = page.getViewport({ scale: 1 });
          const fitScale = (maxWidth / unscaledViewport.width) * scale;
          const viewport = page.getViewport({ scale: fitScale });

          const wrapper = document.createElement("div");
          wrapper.className = "mb-8 flex flex-col items-center";

          const canvas = document.createElement("canvas");
          canvas.className = "shadow-lg rounded-lg border border-gray-200 bg-white block";
          canvas.width = Math.floor(viewport.width * dpr);
          canvas.height = Math.floor(viewport.height * dpr);
          canvas.style.width = `${Math.floor(viewport.width)}px`;
          canvas.style.height = `${Math.floor(viewport.height)}px`;

          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            await page.render({
              canvasContext: ctx,
              viewport,
            }).promise;
          }

          if (cancelled) return;
          wrapper.appendChild(canvas);

          const label = document.createElement("span");
          label.className = "mt-2 text-xs text-gray-400 font-mono";
          label.textContent = `Page ${pageNum} of ${total}`;
          wrapper.appendChild(label);

          container.appendChild(wrapper);
        }
      } catch (err) {
        if (!cancelled) {
          onLoadError?.(err instanceof Error ? err.message : "Failed to render PDF");
        }
      } finally {
        if (!cancelled) setRendering(false);
      }
    }

    renderPdf();

    return () => {
      cancelled = true;
      if (pdfDoc && typeof pdfDoc.destroy === "function") {
        pdfDoc.destroy().catch(() => {});
      }
    };
  }, [fileUrl, scale, maxWidth, onLoadSuccess, onLoadError]);

  return (
    <div className="relative flex flex-col items-center py-8 min-h-[400px]">
      {rendering && pageCount === 0 && (
        <div className="flex items-center justify-center h-64">
          <div className="text-center">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600 mx-auto" />
            <p className="mt-2 text-sm text-gray-600">Loading PDF...</p>
          </div>
        </div>
      )}
      <div ref={containerRef} className="max-w-full mx-auto" />
    </div>
  );
}
