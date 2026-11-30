import { NextRequest, NextResponse } from "next/server";
import { verifyCsrfRequest } from "@/lib/csrf";
import { renderHtmlToPdf } from "@/lib/browser";
import { DEFAULT_PDF_CONFIG } from "@/lib/pdf-config";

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
      qrDataUrl?: string;
      headerTitle?: string;
      shopName?: string;
      accountName?: string;
      targetDisplay?: string;
      amountText?: string;
      footerNote?: string;
      accentColor?: string;
      isPromptPay?: boolean;
    };

    if (!body.qrDataUrl || !body.qrDataUrl.startsWith("data:image/")) {
      return NextResponse.json({ error: "Invalid QR image data." }, { status: 400 });
    }

    const accent = /^#[0-9a-fA-F]{3,8}$/.test(body.accentColor || "")
      ? body.accentColor!
      : "#113566";
    const headerTitle = body.headerTitle?.trim() || (body.isPromptPay ? "THAI QR PAYMENT · พร้อมเพย์" : "SCAN QR CODE");
    const shopName = body.shopName?.trim() || "";
    const accountName = body.accountName?.trim() || "";
    const targetDisplay = body.targetDisplay?.trim() || "";
    const amountText = body.amountText?.trim() || "";
    const footerNote = body.footerNote?.trim() || "สแกนจ่ายได้ทุกแอปธนาคาร · Powered by PDFtion Local";

    const html = `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8" />
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+Thai:wght@400;600;700;800&display=swap" />
  <style>
    @page { size: A5 portrait; margin: 0; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 28px;
      font-family: "Noto Sans Thai", system-ui, sans-serif;
      background: #f3f4f6;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    .standee {
      width: 100%;
      max-width: 440px;
      background: #ffffff;
      border-radius: 20px;
      overflow: hidden;
      border: 4px solid #111827;
      box-shadow: 0 12px 30px rgba(0,0,0,0.12);
      text-align: center;
    }
    .top-bar {
      background: ${accent};
      color: #ffffff;
      padding: 22px 20px 18px;
    }
    .top-bar h1 {
      margin: 0;
      font-size: 20px;
      font-weight: 800;
      letter-spacing: 0.4px;
    }
    .shop {
      margin-top: 6px;
      font-size: 16px;
      font-weight: 700;
      opacity: 0.96;
    }
    .body {
      padding: 24px 24px 20px;
    }
    .qr-wrap {
      display: inline-block;
      padding: 14px;
      border: 3px solid ${accent};
      border-radius: 16px;
      background: #ffffff;
    }
    .qr-wrap img {
      width: 240px;
      height: 240px;
      display: block;
    }
    .amount {
      margin: 16px auto 0;
      display: inline-block;
      padding: 6px 20px;
      border-radius: 999px;
      background: #fef3c7;
      border: 2px solid #f59e0b;
      color: #92400e;
      font-size: 20px;
      font-weight: 800;
    }
    .account {
      margin-top: 14px;
      font-size: 16px;
      font-weight: 700;
      color: #111827;
    }
    .target {
      margin-top: 4px;
      font-size: 14px;
      font-weight: 600;
      color: #4b5563;
      letter-spacing: 0.5px;
    }
    .footer {
      margin-top: 18px;
      padding: 12px 16px;
      background: #f9fafb;
      border-top: 2px dashed #d1d5db;
      font-size: 11px;
      color: #6b7280;
    }
  </style>
</head>
<body>
  <div class="standee">
    <div class="top-bar">
      <h1>${esc(headerTitle)}</h1>
      ${shopName ? `<div class="shop">${esc(shopName)}</div>` : ""}
    </div>
    <div class="body">
      <div class="qr-wrap">
        <img src="${body.qrDataUrl}" alt="QR Code" />
      </div>
      ${amountText ? `<div><span class="amount">${esc(amountText)}</span></div>` : ""}
      ${accountName ? `<div class="account">${esc(accountName)}</div>` : ""}
      ${targetDisplay ? `<div class="target">${esc(targetDisplay)}</div>` : ""}
    </div>
    <div class="footer">${esc(footerNote)}</div>
  </div>
</body>
</html>`;

    const pdfBytes = await renderHtmlToPdf(html, {
      ...DEFAULT_PDF_CONFIG,
      pageSize: "a4",
      margins: { top: 0, right: 0, bottom: 0, left: 0 },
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
      { error: err instanceof Error ? err.message : "QR PDF export failed." },
      { status: 500 }
    );
  }
}
