"use client";

import { useState } from "react";
import { X } from "lucide-react";

export function AnnouncementBanner() {
  const [open, setOpen] = useState(true);
  if (!open) return null;

  return (
    <div className="bg-green-100 border-b-4 border-black">
      <div className="container mx-auto px-4 py-2.5">
        <div className="flex items-center justify-between gap-4">
          <p className="text-xs sm:text-sm text-black flex-grow text-center font-mono">
            <strong>Self-Hosted Personal Edition:</strong> All Pro features unlocked —{" "}
            <strong>No Watermark</strong>, <strong>Markdown &amp; Plain Text</strong>,{" "}
            <strong>Batch + Crawling</strong>, <strong>Custom CSS</strong>, and{" "}
            <strong>Local REST API</strong> with zero tracking!
          </p>
          <button
            onClick={() => setOpen(false)}
            className="shrink-0 text-black hover:text-gray-600 transition-colors"
            aria-label="Close announcement"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
