import { NextRequest, NextResponse } from "next/server";
import { verifyCsrfRequest } from "@/lib/csrf";
import { renderHtmlToPdf } from "@/lib/browser";
import { DEFAULT_PDF_CONFIG } from "@/lib/pdf-config";
import type { ShopeeProduct } from "@/lib/shopee";

export const runtime = "nodejs";
export const maxDuration = 60;

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function POST(req: NextRequest) {
  if (!verifyCsrfRequest(req)) {
    return new NextResponse("CSRF token validation failed", {
      status: 403,
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
    });
  }

  try {
    const body = (await req.json()) as {
      title?: string;
      products?: ShopeeProduct[];
    };
    const products = Array.isArray(body.products) ? body.products.slice(0, 120) : [];
    if (products.length === 0) {
      return NextResponse.json({ error: "No products to export." }, { status: 400 });
    }

    const catalogTitle = body.title?.trim() || "Shopee Product Catalog";
    const generatedAt = new Date().toLocaleString("th-TH");

    const cardsHtml = products
      .map(
        (p) => `
      <a class="card" href="${esc(p.url)}">
        <div class="thumb">
          ${p.image ? `<img src="${esc(p.image)}" alt="" />` : `<div class="no-img">No Image</div>`}
          ${p.discountPercent ? `<span class="disc">-${p.discountPercent}%</span>` : ""}
          <span class="sec">${esc(p.section)}</span>
        </div>
        <div class="info">
          <div class="name">${esc(p.title)}</div>
          <div class="price-row">
            <span class="price">${esc(p.priceText)}</span>
            ${p.originalPriceText ? `<span class="orig">${esc(p.originalPriceText)}</span>` : ""}
          </div>
          <div class="meta">
            ${p.rating ? `<span>★ ${esc(p.rating)}</span>` : ""}
            ${p.soldText ? `<span>${esc(p.soldText)}</span>` : ""}
            ${p.location ? `<span>${esc(p.location)}</span>` : ""}
          </div>
        </div>
      </a>`
      )
      .join("\n");

    const html = `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8" />
  <title>${esc(catalogTitle)}</title>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+Thai:wght@400;600;700&display=swap" />
  <style>
    @page { size: A4 portrait; background: #ffffff; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: "Noto Sans Thai", system-ui, sans-serif;
      color: #111827;
      background: #ffffff;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      border-bottom: 3px solid #ee4d2d;
      padding-bottom: 10px;
      margin-bottom: 16px;
    }
    .header h1 { margin: 0; font-size: 20px; color: #ee4d2d; }
    .header p { margin: 2px 0 0; font-size: 11px; color: #6b7280; }
    .grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 12px;
    }
    .card {
      border: 1.5px solid #e5e7eb;
      border-radius: 8px;
      overflow: hidden;
      text-decoration: none;
      color: inherit;
      display: flex;
      flex-direction: column;
      page-break-inside: avoid;
      break-inside: avoid;
      background: #fff;
    }
    .thumb {
      position: relative;
      width: 100%;
      aspect-ratio: 1 / 1;
      background: #f9fafb;
      overflow: hidden;
    }
    .thumb img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .no-img {
      width: 100%;
      height: 100%;
      display: flex;
      align-items: center;
      justify-content: center;
      color: #9ca3af;
      font-size: 11px;
    }
    .disc {
      position: absolute;
      top: 6px;
      right: 6px;
      background: #fef08a;
      color: #b91c1c;
      font-weight: 700;
      font-size: 10px;
      padding: 2px 6px;
      border-radius: 4px;
      border: 1px solid #f59e0b;
    }
    .sec {
      position: absolute;
      top: 6px;
      left: 6px;
      background: #ee4d2d;
      color: #fff;
      font-weight: 700;
      font-size: 9px;
      padding: 2px 5px;
      border-radius: 4px;
    }
    .info { padding: 8px 10px; display: flex; flex-direction: column; gap: 5px; flex: 1; }
    .name {
      font-size: 11px;
      line-height: 1.35;
      font-weight: 600;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
      min-height: 30px;
    }
    .price-row { display: flex; align-items: baseline; gap: 6px; }
    .price { font-size: 14px; font-weight: 700; color: #ee4d2d; }
    .orig { font-size: 10px; color: #9ca3af; text-decoration: line-through; }
    .meta {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      font-size: 9.5px;
      color: #6b7280;
      margin-top: auto;
    }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1>${esc(catalogTitle)}</h1>
      <p>Generated by PDFtion Local · ${products.length} items · ${esc(generatedAt)}</p>
    </div>
  </div>
  <div class="grid">
    ${cardsHtml}
  </div>
</body>
</html>`;

    const pdfBytes = await renderHtmlToPdf(html, {
      ...DEFAULT_PDF_CONFIG,
      margins: { top: 32, right: 32, bottom: 32, left: 32 },
      showWatermark: false,
    });

    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/octet-stream",
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to export catalog PDF" },
      { status: 500 }
    );
  }
}
