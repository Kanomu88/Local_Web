"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowLeft,
  FileText,
  Layers,
  KeyRound,
  Info,
  PlaySquare,
  Globe,
  ShoppingBag,
  FileStack,
  Sliders,
  Sparkles,
} from "lucide-react";

export function Header({ showBackToApp = false }: { showBackToApp?: boolean }) {
  const pathname = usePathname();

  return (
    <header className="py-3.5 sm:py-4 px-4 sm:px-6 lg:px-8 border-b-4 border-black bg-white">
      <div className="container mx-auto flex flex-wrap justify-between items-center gap-3">
        <Link href="/" className="flex items-center space-x-2 sm:space-x-3 group shrink-0">
          <div className="relative">
            <FileText className="h-6 w-6 sm:h-8 sm:w-8 text-blue-600 transition-transform group-hover:-rotate-6" />
            <div className="absolute inset-0 bg-blue-100 rounded-md -z-10 rotate-6 group-hover:rotate-0 transition-transform" />
          </div>
          <div className="flex items-baseline">
            <span className="text-xl sm:text-2xl font-black tracking-tight font-mono">
              PDF
            </span>
            <span className="text-xl sm:text-2xl font-black tracking-tight text-blue-600 font-mono">
              tion
            </span>
            <div className="hidden sm:flex ml-2 self-center">
              <span className="px-1.5 py-0.5 text-[10px] font-bold uppercase bg-purple-600 text-white rounded tracking-wider border border-black">
                Pro Local
              </span>
            </div>
          </div>
        </Link>

        <nav>
          <ul className="flex flex-wrap gap-2 sm:gap-2.5 items-center font-mono">
            {showBackToApp && (
              <li>
                <Link
                  href="/"
                  className="flex items-center font-semibold hover:text-blue-700 px-1.5 py-1 text-blue-600 text-sm"
                >
                  <ArrowLeft className="w-4 h-4 md:mr-1" />
                  <span className="hidden md:inline">Home</span>
                </Link>
              </li>
            )}
            <li>
              <Link
                href="/batch"
                className={`flex items-center font-semibold hover:text-blue-600 px-1.5 py-1 text-sm ${
                  pathname === "/batch" ? "text-blue-600 underline underline-offset-4" : ""
                }`}
              >
                <Layers className="w-4 h-4 sm:hidden" />
                <span className="hidden sm:inline">Batch</span>
              </Link>
            </li>
            <li>
              <Link
                href="/pdf-tools"
                className={`flex items-center gap-1 font-bold px-2 py-1 border-2 border-black rounded shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] transition-transform hover:translate-x-0.5 hover:translate-y-0.5 hover:shadow-none ${
                  pathname === "/pdf-tools"
                    ? "bg-rose-600 text-white"
                    : "bg-rose-100 text-rose-950 hover:bg-rose-200"
                }`}
              >
                <FileStack className="w-3.5 h-3.5" />
                <span className="hidden sm:inline text-xs">PDF Tools</span>
              </Link>
            </li>
            <li>
              <Link
                href="/media-studio"
                className={`flex items-center gap-1 font-bold px-2 py-1 border-2 border-black rounded shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] transition-transform hover:translate-x-0.5 hover:translate-y-0.5 hover:shadow-none ${
                  pathname === "/media-studio"
                    ? "bg-indigo-600 text-white"
                    : "bg-indigo-100 text-indigo-950 hover:bg-indigo-200"
                }`}
              >
                <Sliders className="w-3.5 h-3.5" />
                <span className="hidden sm:inline text-xs">Media</span>
              </Link>
            </li>
            <li>
              <Link
                href="/studio"
                className={`flex items-center gap-1 font-bold px-2 py-1 border-2 border-black rounded shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] transition-transform hover:translate-x-0.5 hover:translate-y-0.5 hover:shadow-none ${
                  pathname === "/studio" || pathname === "/upscale"
                    ? "bg-emerald-600 text-white"
                    : "bg-emerald-100 text-emerald-950 hover:bg-emerald-200"
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span className="hidden sm:inline text-xs">AI HD &amp; QR</span>
              </Link>
            </li>
            <li>
              <Link
                href="/ytsave"
                className={`flex items-center gap-1 font-bold px-2 py-1 border-2 border-black rounded shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] transition-transform hover:translate-x-0.5 hover:translate-y-0.5 hover:shadow-none ${
                  pathname === "/ytsave"
                    ? "bg-red-600 text-white"
                    : "bg-red-100 text-red-900 hover:bg-red-200"
                }`}
              >
                <PlaySquare className="w-3.5 h-3.5" />
                <span className="hidden sm:inline text-xs">YT Save</span>
              </Link>
            </li>
            <li>
              <Link
                href="/snapwc"
                className={`flex items-center gap-1 font-bold px-2 py-1 border-2 border-black rounded shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] transition-transform hover:translate-x-0.5 hover:translate-y-0.5 hover:shadow-none ${
                  pathname === "/snapwc"
                    ? "bg-teal-600 text-white"
                    : "bg-teal-100 text-teal-950 hover:bg-teal-200"
                }`}
              >
                <Globe className="w-3.5 h-3.5" />
                <span className="hidden sm:inline text-xs">SnapWC</span>
              </Link>
            </li>
            <li>
              <Link
                href="/shopee"
                className={`flex items-center gap-1 font-bold px-2 py-1 border-2 border-black rounded shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] transition-transform hover:translate-x-0.5 hover:translate-y-0.5 hover:shadow-none ${
                  pathname === "/shopee"
                    ? "bg-orange-600 text-white"
                    : "bg-orange-100 text-orange-950 hover:bg-orange-200"
                }`}
              >
                <ShoppingBag className="w-3.5 h-3.5" />
                <span className="hidden sm:inline text-xs">Shopee</span>
              </Link>
            </li>
            <li>
              <Link
                href="/dashboard"
                className={`flex items-center font-semibold hover:text-blue-600 px-1.5 py-1 text-sm ${
                  pathname === "/dashboard" ? "text-blue-600 underline underline-offset-4" : ""
                }`}
              >
                <KeyRound className="w-4 h-4 sm:hidden" />
                <span className="hidden lg:inline">API</span>
              </Link>
            </li>
            <li>
              <Link
                href="/about"
                className={`flex items-center font-semibold hover:text-blue-600 px-1 py-1 text-sm ${
                  pathname === "/about" ? "text-blue-600 underline underline-offset-4" : ""
                }`}
              >
                <Info className="w-4 h-4 sm:hidden" />
                <span className="hidden lg:inline">About</span>
              </Link>
            </li>
          </ul>
        </nav>
      </div>
    </header>
  );
}
