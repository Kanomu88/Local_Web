import fs from "fs";
import puppeteer, { Browser, PaperFormat } from "puppeteer-core";
import { PdfConfig, getThemePalette } from "./pdf-config";

declare global {
  // eslint-disable-next-line no-var
  var __pdftionBrowserPromise: Promise<Browser> | undefined;
}

export function resolveChromeExecutable(): string {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }

  const candidates =
    process.platform === "win32"
      ? [
          "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
          "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
          `${process.env.LOCALAPPDATA || ""}\\Google\\Chrome\\Application\\chrome.exe`,
          "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
          "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
        ]
      : process.platform === "darwin"
        ? [
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
            "/Applications/Chromium.app/Contents/MacOS/Chromium",
          ]
        : [
            "/usr/bin/google-chrome",
            "/usr/bin/google-chrome-stable",
            "/usr/bin/chromium",
            "/usr/bin/chromium-browser",
          ];

  for (const p of candidates) {
    if (p && fs.existsSync(p)) return p;
  }

  throw new Error(
    "No Chromium/Chrome/Edge executable found. Set CHROME_PATH environment variable."
  );
}

export async function getBrowser(): Promise<Browser> {
  if (global.__pdftionBrowserPromise) {
    try {
      const existing = await global.__pdftionBrowserPromise;
      if (existing.connected) return existing;
    } catch {
      // relaunch below
    }
  }

  const executablePath = resolveChromeExecutable();
  global.__pdftionBrowserPromise = puppeteer.launch({
    executablePath,
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--disable-gpu",
      "--font-render-hinting=none",
    ],
  });

  const browser = await global.__pdftionBrowserPromise;
  browser.on("disconnected", () => {
    global.__pdftionBrowserPromise = undefined;
  });
  return browser;
}

const PAPER_FORMAT_MAP: Record<PdfConfig["pageSize"], PaperFormat> = {
  a4: "A4",
  letter: "Letter",
  legal: "Legal",
  tabloid: "Tabloid",
};

export async function renderHtmlToPdf(html: string, config: PdfConfig): Promise<Uint8Array> {
  const browser = await getBrowser();
  const page = await browser.newPage();

  try {
    await page.setViewport({ width: 1200, height: 900, deviceScaleFactor: 2 });

    // Load HTML and wait for images & fonts
    await page.setContent(html, {
      waitUntil: "load",
      timeout: 30_000,
    });

    // Wait for images & web fonts to settle (gracefully ignore offline/timeout)
    await page
      .evaluate(async () => {
        const imgs = Array.from(document.images);
        await Promise.race([
          Promise.all(
            imgs.map((img) =>
              img.complete
                ? Promise.resolve()
                : new Promise((res) => {
                    img.onload = res;
                    img.onerror = res;
                  })
            )
          ),
          new Promise((r) => setTimeout(r, 5000)),
        ]);
        if (document.fonts && document.fonts.ready) {
          await Promise.race([
            document.fonts.ready,
            new Promise((r) => setTimeout(r, 4000)),
          ]);
        }
      })
      .catch(() => {});

    const palette = getThemePalette(config.theme, config.themeVariant);

    const footerTemplate = config.showWatermark
      ? `<div style="width:100%;text-align:center;font-size:9px;color:${palette.muted};font-family:sans-serif;padding-bottom:6px;">Generated with PDFtion Local</div>`
      : `<div></div>`;

    const pdfBuffer = await page.pdf({
      format: PAPER_FORMAT_MAP[config.pageSize],
      landscape: config.orientation === "landscape",
      printBackground: true,
      preferCSSPageSize: true,
      margin: {
        top: `${config.margins.top}px`,
        right: `${config.margins.right}px`,
        bottom: `${Math.max(config.margins.bottom, config.showWatermark ? 28 : 0)}px`,
        left: `${config.margins.left}px`,
      },
      displayHeaderFooter: config.showWatermark,
      headerTemplate: `<div></div>`,
      footerTemplate,
      timeout: 45_000,
    });

    return pdfBuffer;
  } finally {
    await page.close().catch(() => {});
  }
}
