import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["puppeteer-core", "ffmpeg-static", "sharp"],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
