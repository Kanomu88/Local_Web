import { AnnouncementBanner } from "@/components/AnnouncementBanner";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { SnapWcClient } from "@/components/SnapWcClient";

export const metadata = {
  title: "SnapWC Local — Universal Video, Image & Subtitle Downloader | PDFtion Local",
  description:
    "Download videos, audio, image galleries (ZIP), covers, and subtitles from TikTok, X, Instagram, Facebook, Reddit, Pinterest, and 1,700+ sites locally.",
};

export default function SnapWcPage() {
  return (
    <div className="flex flex-col min-h-screen bg-gray-50">
      <AnnouncementBanner />
      <Header showBackToApp />
      <main className="flex-grow">
        <SnapWcClient />
      </main>
      <Footer />
    </div>
  );
}
