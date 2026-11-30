import { AnnouncementBanner } from "@/components/AnnouncementBanner";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { PdfToolsClient } from "@/components/PdfToolsClient";

export const metadata = {
  title: "PDF Tools Local (iLovePDF) — Merge, Split, Rotate, Watermark, Compress | PDFtion Local",
  description:
    "100% private in-browser PDF toolbox: Merge, Split, Rotate & Reorder, Thai Watermark & Page Numbers, Compress, Images to PDF, and PDF to Images ZIP.",
};

export default function PdfToolsPage() {
  return (
    <div className="flex flex-col min-h-screen bg-gray-50">
      <AnnouncementBanner />
      <Header showBackToApp />
      <main className="flex-grow">
        <PdfToolsClient />
      </main>
      <Footer />
    </div>
  );
}
