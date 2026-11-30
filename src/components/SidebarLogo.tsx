import Link from "next/link";
import { FileText } from "lucide-react";

export function SidebarLogo({ subtitle }: { subtitle: string }) {
  return (
    <Link
      href="/"
      className="flex items-center space-x-2 mb-2 group px-4 py-4 border-b border-gray-200"
    >
      <div className="relative">
        <FileText className="h-8 w-8 text-blue-600 transition-transform group-hover:-rotate-6" />
        <div className="absolute inset-0 bg-blue-100 rounded-md -z-10 rotate-6 group-hover:rotate-0 transition-transform" />
      </div>
      <div className="leading-none">
        <div className="flex items-baseline">
          <span className="text-2xl font-black tracking-tight font-mono">PDF</span>
          <span className="text-2xl font-black tracking-tight text-blue-600 font-mono">
            tion
          </span>
        </div>
        <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
          {subtitle}
        </span>
      </div>
    </Link>
  );
}
