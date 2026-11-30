import { AnnouncementBanner } from "@/components/AnnouncementBanner";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { InputForm } from "@/components/InputForm";
import { Palette, Layers, Code2, ShieldCheck } from "lucide-react";

export default function HomePage() {
  return (
    <div className="flex flex-col min-h-screen bg-gray-50">
      <AnnouncementBanner />
      <Header />

      <main className="flex-grow">
        <section className="py-12 sm:py-16 px-4 sm:px-6 lg:px-8">
          <div className="container mx-auto max-w-4xl text-center">
            <h1 className="text-4xl sm:text-5xl md:text-6xl font-black font-mono tracking-tight text-black mb-5 leading-tight">
              Transform Your Content into
              <br />
              Beautiful PDFs
            </h1>
            <p className="text-base sm:text-xl text-gray-600 font-mono mb-10 max-w-2xl mx-auto">
              Convert Notion pages, Markdown, or plain text into professionally formatted PDFs in
              seconds — 100% locally.
            </p>

            <InputForm />
          </div>
        </section>

        <section className="py-12 px-4 sm:px-6 lg:px-8 border-t-4 border-black bg-white">
          <div className="container mx-auto max-w-5xl">
            <h2 className="text-2xl sm:text-3xl font-black font-mono text-center mb-10">
              Everything Unlocked Locally
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
              <div className="p-5 border-4 border-black shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] bg-blue-50">
                <Palette className="w-7 h-7 text-blue-700 mb-3" />
                <h3 className="font-bold font-mono text-base mb-1.5">10 Themes &amp; 9 Fonts</h3>
                <p className="text-xs sm:text-sm text-gray-700">
                  Light &amp; Dark palettes (Paper, Nord, Solarized, Forest), margins, heading
                  breaks, KaTeX math &amp; Custom CSS.
                </p>
              </div>
              <div className="p-5 border-4 border-black shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] bg-yellow-50">
                <Layers className="w-7 h-7 text-yellow-700 mb-3" />
                <h3 className="font-bold font-mono text-base mb-1.5">Batch &amp; Sub-page Crawl</h3>
                <p className="text-xs sm:text-sm text-gray-700">
                  Paste multiple Notion URLs or crawl up to 100 linked sub-pages, then export as a
                  ZIP archive or single merged PDF.
                </p>
              </div>
              <div className="p-5 border-4 border-black shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] bg-green-50">
                <Code2 className="w-7 h-7 text-green-700 mb-3" />
                <h3 className="font-bold font-mono text-base mb-1.5">Built-in REST API</h3>
                <p className="text-xs sm:text-sm text-gray-700">
                  Compatible <code>POST /api/v1/notion/generate</code> with Bearer tokens, usage
                  charts, and request logs.
                </p>
              </div>
              <div className="p-5 border-4 border-black shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] bg-purple-50">
                <ShieldCheck className="w-7 h-7 text-purple-700 mb-3" />
                <h3 className="font-bold font-mono text-base mb-1.5">100% Private &amp; Clean</h3>
                <p className="text-xs sm:text-sm text-gray-700">
                  Rendered via your own local Chrome engine. No watermarks, no subscriptions, no
                  external webhooks or telemetry.
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}
