import Link from "next/link";

export function Footer() {
  return (
    <footer className="border-t-2 border-black bg-white">
      <div className="container mx-auto px-4 py-6">
        <div className="flex flex-col md:flex-row justify-between items-center gap-4 text-sm text-gray-600 font-mono">
          <div>
            PDFtion Local — Self-Hosted Edition (100% Private · Zero Tracking · No Watermark)
          </div>
          <div className="flex flex-wrap justify-center gap-4 sm:gap-5">
            <Link href="/batch" className="hover:text-blue-600">
              Batch
            </Link>
            <Link href="/pdf-tools" className="hover:text-rose-600">
              PDF Tools
            </Link>
            <Link href="/media-studio" className="hover:text-indigo-600">
              Media Studio
            </Link>
            <Link href="/studio" className="hover:text-emerald-600">
              AI HD &amp; QR
            </Link>
            <Link href="/ytsave" className="hover:text-red-600">
              YT Save
            </Link>
            <Link href="/snapwc" className="hover:text-teal-600">
              SnapWC
            </Link>
            <Link href="/shopee" className="hover:text-orange-600">
              Shopee
            </Link>
            <Link href="/dashboard" className="hover:text-blue-600">
              API
            </Link>
            <Link href="/about" className="hover:text-blue-600">
              About
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
