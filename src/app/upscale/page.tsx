import { AnnouncementBanner } from "@/components/AnnouncementBanner";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { AiQrStudioClient } from "@/components/AiQrStudioClient";

export const metadata = {
  title: "AI Image Upscaler 4x (Real-ESRGAN) & Photo Enhancer | PDFtion Local",
  description:
    "Upscale blurry or low-resolution images 2x–4x using offline Real-ESRGAN ONNX models (v3, x4plus, Anime 6B) with Unsharp Mask, Denoise, Auto-Contrast, and Before/After Zoom comparison.",
};

export default function UpscalePage() {
  return (
    <div className="flex flex-col min-h-screen bg-gray-50">
      <AnnouncementBanner />
      <Header showBackToApp />
      <main className="flex-grow">
        <AiQrStudioClient initialMode="upscale" />
      </main>
      <Footer />
    </div>
  );
}
