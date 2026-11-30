import { AnnouncementBanner } from "@/components/AnnouncementBanner";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { YtSaveClient } from "@/components/YtSaveClient";

export const metadata = {
  title: "YTSave Local — Free YouTube Video & Audio Downloader | PDFtion Local",
  description:
    "Download YouTube videos 1080p - 2K - 4K MP4, M4A & MP3 audio, and subtitles locally.",
};

export default function YtSavePage() {
  return (
    <div className="flex flex-col min-h-screen bg-gray-50">
      <AnnouncementBanner />
      <Header showBackToApp />
      <main className="flex-grow">
        <YtSaveClient />
      </main>
      <Footer />
    </div>
  );
}
