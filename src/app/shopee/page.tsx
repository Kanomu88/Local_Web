import { AnnouncementBanner } from "@/components/AnnouncementBanner";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { ShopeeClient } from "@/components/ShopeeClient";

export const metadata = {
  title: "Shopee Local — Product Showcase & PDF Catalog Studio | PDFtion Local",
  description:
    "Sync visible Shopee Thailand products from your own open Chrome tab or Official Shopee Affiliate API, filter & sort locally, and export printable PDF Catalogs, CSV, or JSON.",
};

export default function ShopeePage() {
  return (
    <div className="flex flex-col min-h-screen bg-gray-50">
      <AnnouncementBanner />
      <Header showBackToApp />
      <main className="flex-grow">
        <ShopeeClient />
      </main>
      <Footer />
    </div>
  );
}
