import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { DashboardClient } from "@/components/DashboardClient";

export default function DashboardPage() {
  return (
    <div className="flex flex-col min-h-screen bg-gray-50">
      <Header showBackToApp />
      <main className="flex-grow">
        <DashboardClient />
      </main>
      <Footer />
    </div>
  );
}
