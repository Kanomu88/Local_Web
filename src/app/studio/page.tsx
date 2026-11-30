import { AnnouncementBanner } from "@/components/AnnouncementBanner";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { AiQrStudioClient } from "@/components/AiQrStudioClient";

export const metadata = {
  title: "AI Image Studio (Upscale 4x · Remove.bg · QR PromptPay) | PDFtion Local",
  description:
    "Upscale photos 2x–4x with Real-ESRGAN ONNX, remove image backgrounds offline with rembg AI, and generate custom Thai PromptPay EMVCo QR codes & printable PDF standees.",
};

export default function StudioPage() {
  return (
    <div className="flex flex-col min-h-screen bg-gray-50">
      <AnnouncementBanner />
      <Header showBackToApp />
      <main className="flex-grow">
        <AiQrStudioClient />
      </main>
      <Footer />
    </div>
  );
}
