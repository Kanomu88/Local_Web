# PDFtion Local — Self-Hosted Notion / Markdown / Text to PDF Studio

A 100% self-hosted personal PDF conversion studio built with **Next.js 15**, **Puppeteer Core (Local Chrome)**, **pdf.js**, **KaTeX**, **Highlight.js**, **JSZip**, and **pdf-lib**.

## Features
- **Notion URL → PDF** (Hybrid Notion API v3 structured renderer + Headless Chrome DOM fallback)
- **Markdown → PDF** (GFM tables, syntax highlighting, inline `$...$` & block `$$...$$` KaTeX math)
- **Plain Text → PDF**
- **Live PDF Preview Studio** (`/preview`):
  - 10 Light & Dark theme palettes (`Pure White`, `Warm Paper`, `Light Gray`, `Soft Mint`, `Cool Sky`, `Dark Gray`, `Solarized Dark`, `Nord Dark`, `Deep Space`, `Dark Forest`)
  - 9 Google Fonts (`Inter`, `Roboto`, `Merriweather`, `Lato`, `Playfair Display`, `Source Sans Pro`, `Nunito`, `Montserrat`, `Fira Code`)
  - Margins, Page Size (`A4`, `Letter`, `Legal`, `Tabloid`), Orientation (`Portrait`/`Landscape`), `Split pages by Heading 1`
  - Code Highlighting Themes (`GitHub`, `Dracula`, `Solarized`), Equation Font & Scale, Custom CSS, Optional Watermark (OFF by default)
  - Save / Load Presets locally in browser
- **Batch Mode & Sub-Page Crawling** (`/batch`):
  - Paste multiple Notion URLs or crawl up to 100 linked public sub-pages
  - Real-time NDJSON streaming verification & rendering progress
  - Export as **ZIP Archive** or **Single Merged PDF**
- **Local REST API & Dashboard** (`/dashboard`):
  - `POST /api/v1/notion/generate` with `Authorization: Bearer pdftion_<token>`
  - Create / Revoke tokens, usage charts (7d/30d), and recent API call logs
- **YTSave Local — YouTube Video & Audio Downloader** (`/ytsave`):
  - Paste any YouTube Video, Shorts, Music, or finished Live URL
  - Video MP4 up to 1080p / 2K / 4K (auto-merged locally with `yt-dlp` + `ffmpeg-static`)
  - Original M4A audio, high-quality MP3 VBR conversion, multi-language audio tracks, and SRT/VTT subtitles
  - Real-time SSE progress bar with multi-step pipeline & Cancel/Stop support
- **SnapWC Local — Universal Multi-Platform Media Downloader** (`/snapwc`):
  - Supports TikTok, Instagram, X (Twitter), Facebook, Reddit, Pinterest, Threads, Bilibili, Douyin, Dailymotion, SoundCloud, Vimeo, Twitch, Xiaohongshu, Suno & 1,700+ sites
  - Smart URL extraction from pasted share text containing prose/hashtags
  - Local parse history dropdown (up to 2,000 items, sort & clear)
  - Cover/thumbnail preview + download, Image Gallery extraction + **Download All as ZIP**, Muxed / Video / Audio columns with Copy Direct Link, HLS/DASH support & Subtitle search filter
- **Shopee Local — Product Showcase & PDF Catalog Studio** (`/shopee`):
  - Sync visible Shopee Thailand product cards from your own open Chrome tab (`127.0.0.1:9222` CDP) without bypassing verification or touching cookies
  - Official **Shopee Affiliate Open API** (`productOfferV2` GraphQL) support + JSON/CSV import
  - Filter by keyword, section, price range, sort by price or discount %, select curated subsets
  - 1-Click Export to **Printable Thai PDF Catalog** (Noto Sans Thai), **CSV (UTF-8 BOM for Excel)**, or **JSON**
- **PDF Tools Local (iLovePDF)** (`/pdf-tools`):
  - 100% in-browser Merge PDF, Split/Extract pages (range or all-to-ZIP), Visual Rotate/Reorder/Delete thumbnails, Thai Unicode Watermark & Page Numbers, Lossless/Smart-DPI Compress, Images → PDF, and PDF → Images ZIP
- **Media Studio (Squoosh + FFmpeg)** (`/media-studio`):
  - Batch WebP / AVIF / MozJPEG / PNG optimizer powered by `sharp` with interactive Before/After split slider & ZIP download
  - Local `ffmpeg` video/audio converter (MP4, WebM, 2-Pass Palette GIF, MP3, M4A, WAV, FLAC) with Trim Start/End, resolution scale, CRF & mute toggle
- **AI Image Studio — Upscale 4x, Remove.bg & QR PromptPay** (`/studio`, `/upscale`):
  - **Real-ESRGAN AI Upscaler 2x / 4x** (`realesr-general-x4v3`, `RealESRGAN_x4plus`, `RealESRGAN_x4plus_anime_6B`) with tiled ONNX inference, supersampled 2x, Unsharp Mask, Denoise, Auto-Contrast, Before/After Zoom slider & 1-click handoff to Remove.bg
  - Offline ONNX AI background remover (`rembg` models: `u2netp`, `isnet-general-use`, `u2net`, `u2net_human_seg`) with instant transparent/white/solid/gradient/drop-shadow background studio
  - Thai **PromptPay (EMVCo CRC-16)** QR generator (mobile/national ID/e-Wallet + optional fixed `฿` amount), URL, Wi-Fi, vCard, custom colors/dots/logo, PNG/SVG download & printable **A5 PDF Standee**

## Getting Started

```bash
npm install
npm run dev
# or for production:
npm run build
npm run start
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### Optional Environment Variables
- `CHROME_PATH`: Custom path to Chrome/Edge/Chromium binary (auto-detected by default on Windows/macOS/Linux)
- `API_RATE_LIMIT_PER_MINUTE`: Default `30`
- `API_MONTHLY_LIMIT`: Default `10000`
