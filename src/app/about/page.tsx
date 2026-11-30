import Link from "next/link";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";

export default function AboutPage() {
  return (
    <div className="flex flex-col min-h-screen bg-gray-50">
      <Header showBackToApp />
      <main className="flex-grow container mx-auto max-w-3xl py-12 px-4 space-y-8">
        <h1 className="text-4xl font-black font-mono">About PDFtion Local</h1>
        <div className="border-4 border-black bg-white shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] p-6 space-y-4 text-gray-700 leading-relaxed">
          <p>
            <strong>PDFtion Local</strong> is a self-hosted personal PDF studio built with{" "}
            <strong>Next.js 15</strong>, <strong>Puppeteer / Local Headless Chrome</strong>,{" "}
            <strong>Mozilla pdf.js</strong>, <strong>KaTeX</strong>,{" "}
            <strong>Highlight.js</strong>, <strong>JSZip</strong>, and <strong>pdf-lib</strong>.
          </p>
          <h2 className="text-xl font-bold font-mono text-black pt-2">How It Works</h2>
          <ul className="list-disc pl-5 space-y-2 text-sm">
            <li>
              <strong>Hybrid Notion Engine:</strong> Fetches structured Notion blocks via Notion&apos;s
              public API v3 and automatically falls back to Headless Chrome DOM extraction if needed.
            </li>
            <li>
              <strong>Full Customization:</strong> Supports all 10 Light/Dark theme palettes, 9
              Google Fonts, custom margins, page sizes (A4/Letter/Legal/Tabloid), orientation,
              Heading 1 page splitting, code themes, KaTeX equations, and Custom CSS.
            </li>
            <li>
              <strong>Batch &amp; Crawl Streaming:</strong> Streams NDJSON verification and render
              progress in real time, then bundles outputs into a ZIP archive or merges them into a
              single PDF.
            </li>
            <li>
              <strong>100% Private:</strong> Zero external analytics, zero Session Replay, zero
              external webhooks, and no forced watermarks.
            </li>
          </ul>
          <div className="pt-4">
            <Link href="/" className="btn-brutalist px-6 py-2.5 text-sm font-mono">
              Start Converting
            </Link>
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}
