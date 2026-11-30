"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Link as LinkIcon, ArrowRight, Sparkles } from "lucide-react";
import { extractNotionPageId } from "@/lib/utils";

type InputTab = "notion" | "markdown" | "text";

const SAMPLE_MARKDOWN = `# Project Architecture Notes

Welcome to **PDFtion Local** — your self-hosted, 100% private Notion & Markdown to PDF studio!

## Key Capabilities
- **10 Color Themes** (Light & Dark palettes including Warm Paper, Solarized, Nord)
- **9 Google Fonts** + full Typography, Margin, and Heading Scale controls
- **Syntax Highlighting** (GitHub, Dracula, Solarized)
- **LaTeX Equations** via KaTeX: inline $E = mc^2$ and block formulas:

$$\\int_{0}^{\\infty} e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}$$

## Sample Code Block
\`\`\`typescript
export async function generatePdf(pageId: string) {
  const res = await fetch(\`/api/pdf?pageId=\${pageId}\`, { method: "POST" });
  return res.blob();
}
\`\`\`

## Comparison Table
| Feature | Free Cloud | PDFtion Local |
| :--- | :--- | :--- |
| Watermark | Yes | **None** |
| Batch & Crawl | Pro Only | **Unlocked** |
| REST API | Paid Add-on | **Unlimited Local** |
| External Telemetry | Multiple | **Zero** |

> Tip: Try enabling **"Split pages by Heading 1"** in the sidebar to see automatic page breaks!
`;

export function InputForm() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<InputTab>("notion");
  const [notionUrl, setNotionUrl] = useState("");
  const [markdown, setMarkdown] = useState("");
  const [plainText, setPlainText] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const canSubmit =
    !loading &&
    ((activeTab === "notion" && notionUrl.trim().length > 0) ||
      (activeTab === "markdown" && markdown.trim().length > 0) ||
      (activeTab === "text" && plainText.trim().length > 0));

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (activeTab === "notion") {
      const pageId = extractNotionPageId(notionUrl);
      if (!pageId) {
        setErrorMsg(
          "Invalid Notion URL. Please make sure you've copied the full URL from a public Notion page (must include its 32-character ID)."
        );
        return;
      }
      setLoading(true);
      const sp = new URLSearchParams({
        type: "notion",
        pageId,
        url: notionUrl.trim(),
      });
      router.push(`/preview?${sp.toString()}`);
      return;
    }

    const content = activeTab === "markdown" ? markdown : plainText;
    if (!content.trim()) return;
    setLoading(true);

    // Store in sessionStorage so large docs work reliably without URL length limits
    try {
      sessionStorage.setItem("pdftion_preview_content", content);
      sessionStorage.setItem("pdftion_preview_type", activeTab);
    } catch {
      // fallback to query param below
    }

    const sp = new URLSearchParams({ type: activeTab });
    if (content.length <= 1500) {
      sp.set("content", content);
    } else {
      sp.set("source", "session");
    }
    router.push(`/preview?${sp.toString()}`);
  };

  return (
    <form onSubmit={handleSubmit} className="w-full max-w-2xl mx-auto">
      <div className="relative border-4 border-black shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] bg-white">
        {/* Tabs */}
        <div className="grid w-full grid-cols-3 bg-white border-b-4 border-black h-14">
          <button
            type="button"
            onClick={() => {
              setActiveTab("notion");
              setErrorMsg(null);
            }}
            className={`font-bold font-mono text-sm sm:text-base transition-colors h-full ${
              activeTab === "notion"
                ? "bg-blue-100 text-blue-900"
                : "bg-white text-gray-600 hover:bg-gray-50"
            }`}
          >
            Notion URL
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab("markdown");
              setErrorMsg(null);
            }}
            className={`relative font-bold font-mono text-sm sm:text-base transition-colors border-l-4 border-r-4 border-black h-full ${
              activeTab === "markdown"
                ? "bg-green-100 text-green-900"
                : "bg-white text-gray-600 hover:bg-gray-50"
            }`}
          >
            Markdown
            <span className="absolute -top-3 -right-2 bg-green-600 text-white text-[10px] px-2 py-0.5 rounded-full shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] border-2 border-black z-10">
              Unlocked
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab("text");
              setErrorMsg(null);
            }}
            className={`relative font-bold font-mono text-sm sm:text-base transition-colors h-full ${
              activeTab === "text"
                ? "bg-purple-100 text-purple-900"
                : "bg-white text-gray-600 hover:bg-gray-50"
            }`}
          >
            Plain Text
            <span className="absolute -top-3 -right-2 bg-purple-600 text-white text-[10px] px-2 py-0.5 rounded-full shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] border-2 border-black z-10">
              Unlocked
            </span>
          </button>
        </div>

        {/* Tab Body */}
        <div className="p-4 sm:p-5">
          {activeTab === "notion" && (
            <div>
              <input
                type="url"
                placeholder="https://yourspace.notion.site/Your-Page-Title-123..."
                value={notionUrl}
                onChange={(e) => setNotionUrl(e.target.value)}
                className="w-full mb-4 h-12 px-3 text-base sm:text-lg font-mono border-4 border-black shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] bg-white text-black focus:outline-none"
              />
              <div className="text-blue-900/80 bg-blue-50 p-5 rounded-lg border-2 border-blue-100 space-y-3">
                <div className="flex items-center gap-3">
                  <LinkIcon className="w-5 h-5 shrink-0" />
                  <p className="font-semibold text-sm sm:text-base">
                    Make your page public — processed 100% locally on your machine
                  </p>
                </div>
                <p className="text-xs sm:text-sm text-blue-900/75">
                  Just share your Notion page to web and paste the URL above. Your content is
                  rendered directly by your local Chrome engine — nothing is sent to third-party
                  webhooks or analytics.
                </p>
                <ol className="text-xs sm:text-sm space-y-1.5 text-blue-900/80">
                  <li className="flex gap-2">
                    <span className="font-mono text-blue-600 font-bold">1.</span>
                    <span>Open your Notion page, click &quot;Share&quot; → &quot;Publish&quot; / &quot;Share to web&quot;</span>
                  </li>
                  <li className="flex gap-2">
                    <span className="font-mono text-blue-600 font-bold">2.</span>
                    <span>Copy the public URL and paste it above</span>
                  </li>
                  <li className="flex gap-2">
                    <span className="font-mono text-blue-600 font-bold">3.</span>
                    <span>Customize theme, fonts, margins, math &amp; code styles, and download clean watermark-free PDFs</span>
                  </li>
                </ol>
              </div>
            </div>
          )}

          {activeTab === "markdown" && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-mono font-semibold text-gray-600">
                  Markdown + GFM Tables + Code Blocks + KaTeX ($...$ / $$...$$)
                </label>
                <button
                  type="button"
                  onClick={() => setMarkdown(SAMPLE_MARKDOWN)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-mono font-bold border-2 border-black bg-green-100 hover:bg-green-200 rounded shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]"
                >
                  <Sparkles className="w-3.5 h-3.5" /> Load Sample
                </button>
              </div>
              <textarea
                rows={10}
                value={markdown}
                onChange={(e) => setMarkdown(e.target.value)}
                placeholder="# Title&#10;&#10;Write your Markdown here..."
                className="w-full p-3 text-sm font-mono border-4 border-black shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] bg-white text-black focus:outline-none"
              />
            </div>
          )}

          {activeTab === "text" && (
            <div className="space-y-2">
              <label className="text-xs font-mono font-semibold text-gray-600 block">
                Plain Text Document (paragraphs preserved automatically)
              </label>
              <textarea
                rows={10}
                value={plainText}
                onChange={(e) => setPlainText(e.target.value)}
                placeholder="Paste or type your plain text document here..."
                className="w-full p-3 text-sm font-mono border-4 border-black shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] bg-white text-black focus:outline-none"
              />
            </div>
          )}

          {errorMsg && (
            <div className="mt-4 p-3 border-2 border-red-600 bg-red-50 text-red-700 text-sm font-medium rounded">
              {errorMsg}
            </div>
          )}
        </div>
      </div>

      <button
        type="submit"
        disabled={!canSubmit}
        className="btn-brutalist w-full mt-6 h-12 text-base font-mono"
      >
        {loading ? "Processing..." : "Generate PDF"}
      </button>

      <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Link
          href="/batch"
          className="text-xs inline-flex items-center justify-between px-3 py-2.5 border-4 border-black bg-yellow-100 text-yellow-950 font-bold font-mono rounded-lg shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] hover:bg-yellow-200 transition-colors"
        >
          <span className="flex items-center gap-2 truncate">
            <span className="px-1.5 py-0.5 text-[10px] font-bold uppercase bg-purple-600 text-white rounded">
              Batch
            </span>
            <span className="truncate">Batch &amp; Crawl PDF</span>
          </span>
          <ArrowRight className="w-4 h-4 shrink-0" />
        </Link>

        <Link
          href="/pdf-tools"
          className="text-xs inline-flex items-center justify-between px-3 py-2.5 border-4 border-black bg-rose-100 text-rose-950 font-bold font-mono rounded-lg shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] hover:bg-rose-200 transition-colors"
        >
          <span className="flex items-center gap-2 truncate">
            <span className="px-1.5 py-0.5 text-[10px] font-bold uppercase bg-rose-600 text-white rounded">
              iLovePDF
            </span>
            <span className="truncate">Merge · Split · Compress · Images</span>
          </span>
          <ArrowRight className="w-4 h-4 shrink-0" />
        </Link>

        <Link
          href="/media-studio"
          className="text-xs inline-flex items-center justify-between px-3 py-2.5 border-4 border-black bg-indigo-100 text-indigo-950 font-bold font-mono rounded-lg shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] hover:bg-indigo-200 transition-colors"
        >
          <span className="flex items-center gap-2 truncate">
            <span className="px-1.5 py-0.5 text-[10px] font-bold uppercase bg-indigo-600 text-white rounded">
              Media
            </span>
            <span className="truncate">Squoosh + FFmpeg Converter</span>
          </span>
          <ArrowRight className="w-4 h-4 shrink-0" />
        </Link>

        <Link
          href="/studio"
          className="text-xs inline-flex items-center justify-between px-3 py-2.5 border-4 border-black bg-emerald-100 text-emerald-950 font-bold font-mono rounded-lg shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] hover:bg-emerald-200 transition-colors"
        >
          <span className="flex items-center gap-2 truncate">
            <span className="px-1.5 py-0.5 text-[10px] font-bold uppercase bg-emerald-600 text-white rounded">
              AI HD &amp; QR
            </span>
            <span className="truncate">Upscale 4x · Remove.bg · PromptPay QR</span>
          </span>
          <ArrowRight className="w-4 h-4 shrink-0" />
        </Link>

        <Link
          href="/ytsave"
          className="text-xs inline-flex items-center justify-between px-3 py-2.5 border-4 border-black bg-red-100 text-red-950 font-bold font-mono rounded-lg shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] hover:bg-red-200 transition-colors"
        >
          <span className="flex items-center gap-2 truncate">
            <span className="px-1.5 py-0.5 text-[10px] font-bold uppercase bg-red-600 text-white rounded">
              YT Save
            </span>
            <span className="truncate">YouTube 4K MP4 / MP3</span>
          </span>
          <ArrowRight className="w-4 h-4 shrink-0" />
        </Link>

        <Link
          href="/snapwc"
          className="text-xs inline-flex items-center justify-between px-3 py-2.5 border-4 border-black bg-teal-100 text-teal-950 font-bold font-mono rounded-lg shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] hover:bg-teal-200 transition-colors"
        >
          <span className="flex items-center gap-2 truncate">
            <span className="px-1.5 py-0.5 text-[10px] font-bold uppercase bg-teal-600 text-white rounded">
              SnapWC
            </span>
            <span className="truncate">TikTok · IG · X · 1,700+ Sites</span>
          </span>
          <ArrowRight className="w-4 h-4 shrink-0" />
        </Link>

        <Link
          href="/shopee"
          className="sm:col-span-2 text-xs inline-flex items-center justify-between px-3 py-2.5 border-4 border-black bg-orange-100 text-orange-950 font-bold font-mono rounded-lg shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] hover:bg-orange-200 transition-colors"
        >
          <span className="flex items-center gap-2 truncate">
            <span className="px-1.5 py-0.5 text-[10px] font-bold uppercase bg-orange-600 text-white rounded">
              Shopee
            </span>
            <span className="truncate">Shopee Product Showcase &amp; PDF Catalog (Sync Open Tab / Affiliate API)</span>
          </span>
          <ArrowRight className="w-4 h-4 shrink-0" />
        </Link>
      </div>
    </form>
  );
}
