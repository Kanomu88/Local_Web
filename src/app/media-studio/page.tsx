import { AnnouncementBanner } from "@/components/AnnouncementBanner";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { MediaStudioClient } from "@/components/MediaStudioClient";

export const metadata = {
  title: "Media Studio (Squoosh + FFmpeg) — Image Optimizer & Video/Audio Converter | PDFtion Local",
  description:
    "Optimize & convert images to WebP, AVIF, MozJPEG, PNG with before/after slider, and convert/trim MP4, WebM, GIF, MP3, WAV, FLAC locally with FFmpeg.",
};

export default function MediaStudioPage() {
  return (
    <div className="flex flex-col min-h-screen bg-gray-50">
      <AnnouncementBanner />
      <Header showBackToApp />
      <main className="flex-grow">
        <MediaStudioClient />
      </main>
      <Footer />
    </div>
  );
}
