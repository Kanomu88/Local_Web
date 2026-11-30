"use client";

import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import {
  ShoppingBag,
  RefreshCw,
  Download,
  FileText,
  FileJson,
  FileSpreadsheet,
  Search,
  ExternalLink,
  CheckSquare,
  Square,
  Trash2,
  Chrome,
  KeyRound,
  Upload,
  Sparkles,
  Copy,
  Check,
  AlertTriangle,
  Star,
  MapPin,
  Tag,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import type { ShopeeProduct, OpenBrowserTab } from "@/lib/shopee";
import { getCookieClient, sanitizeFilename } from "@/lib/utils";

type SourceTab = "cdp" | "affiliate" | "import";
type SortOption = "default" | "price-asc" | "price-desc" | "discount-desc";

const STORAGE_PRODUCTS_KEY = "pdftion_shopee_products_v1";
const STORAGE_AFFILIATE_KEY = "pdftion_shopee_affiliate_v1";

const CHROME_CDP_CMD = `& "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --remote-debugging-port=9222 --remote-debugging-address=127.0.0.1 --user-data-dir="C:\\temp\\chrome-cdp" "https://shopee.co.th/"`;

const SAMPLE_IMPORT_JSON = JSON.stringify(
  [
    {
      title: "[ตัวอย่าง] หูฟังไร้สาย Bluetooth 5.4 ตัดเสียงรบกวน ANC แบตอึด 40 ชม.",
      price: 599,
      priceText: "฿599",
      originalPriceText: "฿1,290",
      discountPercent: 54,
      soldText: "ขายแล้ว 2.4พัน",
      rating: "4.9",
      location: "กรุงเทพมหานคร",
      url: "https://shopee.co.th/",
    },
    {
      title: "[ตัวอย่าง] พัดลมพกพาความเร็วสูง 100 ระดับ จอ LED ชาร์จ Type-C",
      price: 249,
      priceText: "฿249",
      originalPriceText: "฿499",
      discountPercent: 50,
      soldText: "ขายแล้ว 5.1พัน",
      rating: "4.8",
      location: "จังหวัดสมุทรปราการ",
      url: "https://shopee.co.th/",
    },
  ],
  null,
  2
);

async function ensureCsrfToken(): Promise<string> {
  let token = getCookieClient("csrf-token");
  if (!token) {
    await fetch("/", { method: "HEAD", cache: "no-store" });
    token = getCookieClient("csrf-token");
  }
  return token || "";
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function parseImportedData(raw: string): ShopeeProduct[] {
  const text = raw.trim();
  if (!text) return [];

  if (text.startsWith("[") || text.startsWith("{")) {
    const parsed = JSON.parse(text);
    const arr = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed.products)
      ? parsed.products
      : [parsed];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return arr.map((item: Record<string, any>, idx: number): ShopeeProduct => {
      const priceNum =
        typeof item.price === "number"
          ? item.price
          : parseFloat(String(item.price || item.priceText || "").replace(/[^\d.]/g, "")) || null;
      const priceText =
        typeof item.priceText === "string" && item.priceText.trim()
          ? item.priceText.trim()
          : priceNum !== null
          ? `฿${priceNum.toLocaleString("th-TH")}`
          : "฿0";
      const disc =
        typeof item.discountPercent === "number"
          ? item.discountPercent
          : parseInt(String(item.discount || item.discountPercent || "").replace(/[^\d]/g, ""), 10) ||
            null;
      return {
        id: String(item.id || `imp-${Date.now()}-${idx}`),
        itemId: item.itemId ? String(item.itemId) : null,
        shopId: item.shopId ? String(item.shopId) : null,
        title: String(item.title || item.name || item.productName || `Imported Item #${idx + 1}`),
        price: priceNum,
        priceText,
        originalPriceText: item.originalPriceText ? String(item.originalPriceText) : null,
        discountPercent: disc,
        soldText: item.soldText ? String(item.soldText) : item.sold ? String(item.sold) : null,
        rating: item.rating ? String(item.rating) : null,
        location: item.location ? String(item.location) : null,
        image: item.image || item.imageUrl ? String(item.image || item.imageUrl) : null,
        url: String(item.url || item.link || "https://shopee.co.th/"),
        section: "Imported",
      };
    });
  }

  // CSV mode
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) {
    throw new Error("CSV must include a header row and at least one data row.");
  }
  const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase().replace(/\s+/g, ""));
  const idxOf = (...names: string[]) => headers.findIndex((h) => names.includes(h));

  const iTitle = idxOf("title", "name", "productname", "product");
  const iPrice = idxOf("price", "pricetext", "amount");
  const iOrig = idxOf("originalprice", "originalpricetext");
  const iDisc = idxOf("discount", "discountpercent", "off");
  const iSold = idxOf("sold", "soldtext", "sales");
  const iRating = idxOf("rating", "stars");
  const iLoc = idxOf("location", "shop", "shopname");
  const iImg = idxOf("image", "imageurl", "thumbnail");
  const iUrl = idxOf("url", "link", "producturl");

  return lines.slice(1).map((line, idx): ShopeeProduct => {
    const cols = parseCsvLine(line);
    const get = (i: number) => (i >= 0 && cols[i] ? cols[i].trim() : "");
    const title = get(iTitle) || cols[0] || `Row ${idx + 1}`;
    const rawPrice = get(iPrice) || cols[1] || "0";
    const priceNum = parseFloat(rawPrice.replace(/[^\d.]/g, "")) || null;
    const priceText = rawPrice.includes("฿")
      ? rawPrice
      : priceNum !== null
      ? `฿${priceNum.toLocaleString("th-TH")}`
      : "฿0";
    const discNum = parseInt(get(iDisc).replace(/[^\d]/g, ""), 10) || null;
    return {
      id: `csv-${Date.now()}-${idx}`,
      itemId: null,
      shopId: null,
      title,
      price: priceNum,
      priceText,
      originalPriceText: get(iOrig) || null,
      discountPercent: discNum,
      soldText: get(iSold) || null,
      rating: get(iRating) || null,
      location: get(iLoc) || null,
      image: get(iImg) || null,
      url: get(iUrl) || "https://shopee.co.th/",
      section: "Imported",
    };
  });
}

export function ShopeeClient() {
  const [sourceTab, setSourceTab] = useState<SourceTab>("cdp");

  // CDP state
  const [cdpEndpoint, setCdpEndpoint] = useState("http://127.0.0.1:9222");
  const [cdpReachable, setCdpReachable] = useState<boolean | null>(null);
  const [cdpAllTabsCount, setCdpAllTabsCount] = useState(0);
  const [openTabs, setOpenTabs] = useState<OpenBrowserTab[]>([]);
  const [selectedTabUrl, setSelectedTabUrl] = useState("");
  const [scrollPasses, setScrollPasses] = useState(2);
  const [appendMode, setAppendMode] = useState(false);
  const [checkingTabs, setCheckingTabs] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [showCdpHelp, setShowCdpHelp] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);

  // Affiliate API state
  const [affAppId, setAffAppId] = useState("");
  const [affSecret, setAffSecret] = useState("");
  const [affRemember, setAffRemember] = useState(false);
  const [affKeyword, setAffKeyword] = useState("");
  const [affLimit, setAffLimit] = useState(20);
  const [affLoading, setAffLoading] = useState(false);

  // Import state
  const [importText, setImportText] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Products & Filters
  const [products, setProducts] = useState<ShopeeProduct[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState("");
  const [sectionFilter, setSectionFilter] = useState<string>("All");
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [sortBy, setSortBy] = useState<SortOption>("default");
  const [catalogTitle, setCatalogTitle] = useState("Shopee Product Catalog");

  // Status / Export
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [brokenImages, setBrokenImages] = useState<Set<string>>(new Set());

  // Restore saved products & optional affiliate keys
  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_PRODUCTS_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) setProducts(parsed);
      }
      const savedAff = localStorage.getItem(STORAGE_AFFILIATE_KEY);
      if (savedAff) {
        const parsed = JSON.parse(savedAff);
        if (parsed?.appId) setAffAppId(parsed.appId);
        if (parsed?.secret) setAffSecret(parsed.secret);
        if (parsed?.appId || parsed?.secret) setAffRemember(true);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_PRODUCTS_KEY, JSON.stringify(products));
    } catch {
      // ignore quota errors
    }
  }, [products]);

  const checkOpenTabs = useCallback(
    async (endpointOverride?: string) => {
      const ep = (endpointOverride ?? cdpEndpoint).trim() || "http://127.0.0.1:9222";
      setCheckingTabs(true);
      try {
        const res = await fetch(`/api/shopee/tabs?cdp=${encodeURIComponent(ep)}`, {
          cache: "no-store",
        });
        const data = await res.json();
        if (data.ok && data.reachable) {
          setCdpReachable(true);
          setCdpAllTabsCount(data.allTabsCount || 0);
          const tabs: OpenBrowserTab[] = Array.isArray(data.tabs) ? data.tabs : [];
          setOpenTabs(tabs);
          setSelectedTabUrl((prev) =>
            prev && tabs.some((t) => t.url === prev) ? prev : tabs[0]?.url || ""
          );
          if (tabs.length === 0) {
            setShowCdpHelp(true);
          }
        } else {
          setCdpReachable(false);
          setOpenTabs([]);
          setSelectedTabUrl("");
          setShowCdpHelp(true);
        }
      } catch {
        setCdpReachable(false);
        setOpenTabs([]);
        setShowCdpHelp(true);
      } finally {
        setCheckingTabs(false);
      }
    },
    [cdpEndpoint]
  );

  // Auto-check local Chrome CDP on mount
  useEffect(() => {
    checkOpenTabs("http://127.0.0.1:9222");
  }, [checkOpenTabs]);

  const mergeProducts = useCallback(
    (incoming: ShopeeProduct[], replace: boolean) => {
      if (replace) {
        setProducts(incoming);
        setSelectedIds(new Set());
        return;
      }
      setProducts((prev) => {
        const map = new Map<string, ShopeeProduct>();
        for (const p of prev) map.set(p.id, p);
        for (const p of incoming) map.set(p.id, p);
        return Array.from(map.values());
      });
    },
    []
  );

  const handleSyncFromTab = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setSyncing(true);
    try {
      const csrf = await ensureCsrfToken();
      const res = await fetch("/api/shopee/sync-tab", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrf,
        },
        body: JSON.stringify({
          cdpEndpoint: cdpEndpoint.trim() || "http://127.0.0.1:9222",
          targetUrl: selectedTabUrl || undefined,
          scrollPasses,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `Sync failed (HTTP ${res.status})`);
      }
      const list: ShopeeProduct[] = Array.isArray(data.products) ? data.products : [];
      if (list.length === 0) {
        setErrorMsg(
          `เชื่อมต่อแท็บ "${data.tabTitle || data.tabUrl}" สำเร็จ แต่ยังไม่พบการ์ดสินค้าในหน้านี้ ลองเลื่อนหน้าหรือเปิดหน้าสินค้า/ค้นหาบน Shopee แล้วกด Sync อีกครั้ง`
        );
      } else {
        mergeProducts(list, !appendMode);
        setStatusMsg(
          `ดึงสินค้าสำเร็จ ${list.length} รายการ จากแท็บ "${data.tabTitle || data.tabUrl}"`
        );
        if (data.tabTitle && catalogTitle === "Shopee Product Catalog") {
          setCatalogTitle(data.tabTitle.slice(0, 60));
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "ไม่สามารถดึงสินค้าจากแท็บ Chrome ได้");
    } finally {
      setSyncing(false);
    }
  };

  const handleAffiliateFetch = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    setAffLoading(true);
    try {
      if (affRemember) {
        localStorage.setItem(
          STORAGE_AFFILIATE_KEY,
          JSON.stringify({ appId: affAppId.trim(), secret: affSecret.trim() })
        );
      } else {
        localStorage.removeItem(STORAGE_AFFILIATE_KEY);
      }

      const csrf = await ensureCsrfToken();
      const res = await fetch("/api/shopee/affiliate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrf,
        },
        body: JSON.stringify({
          appId: affAppId.trim(),
          secret: affSecret.trim(),
          keyword: affKeyword.trim(),
          limit: affLimit,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `Affiliate API failed (HTTP ${res.status})`);
      }
      const list: ShopeeProduct[] = Array.isArray(data.products) ? data.products : [];
      mergeProducts(list, !appendMode);
      setStatusMsg(`ดึงสินค้าจาก Shopee Affiliate API สำเร็จ ${list.length} รายการ`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Affiliate API error");
    } finally {
      setAffLoading(false);
    }
  };

  const handleImportSubmit = () => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const parsed = parseImportedData(importText);
      if (parsed.length === 0) {
        setErrorMsg("ไม่พบรายการสินค้าในข้อมูลที่นำเข้า");
        return;
      }
      mergeProducts(parsed, !appendMode);
      setStatusMsg(`นำเข้าสินค้าสำเร็จ ${parsed.length} รายการ`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "รูปแบบ JSON / CSV ไม่ถูกต้อง");
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || "");
      setImportText(content);
      try {
        const parsed = parseImportedData(content);
        if (parsed.length > 0) {
          mergeProducts(parsed, !appendMode);
          setStatusMsg(`นำเข้าไฟล์ "${file.name}" สำเร็จ ${parsed.length} รายการ`);
          setErrorMsg(null);
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "อ่านไฟล์ไม่สำเร็จ");
      }
    };
    reader.readAsText(file, "utf-8");
    e.target.value = "";
  };

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const min = minPrice ? parseFloat(minPrice) : null;
    const max = maxPrice ? parseFloat(maxPrice) : null;

    let list = products.filter((p) => {
      if (sectionFilter !== "All" && p.section !== sectionFilter) return false;
      if (q) {
        const hay = `${p.title} ${p.location || ""} ${p.section} ${p.itemId || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (min !== null && isFinite(min) && (p.price === null || p.price < min)) return false;
      if (max !== null && isFinite(max) && (p.price === null || p.price > max)) return false;
      return true;
    });

    if (sortBy === "price-asc") {
      list = [...list].sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity));
    } else if (sortBy === "price-desc") {
      list = [...list].sort((a, b) => (b.price ?? -1) - (a.price ?? -1));
    } else if (sortBy === "discount-desc") {
      list = [...list].sort((a, b) => (b.discountPercent ?? -1) - (a.discountPercent ?? -1));
    }
    return list;
  }, [products, searchQuery, sectionFilter, minPrice, maxPrice, sortBy]);

  const exportTargets = useMemo(() => {
    if (selectedIds.size > 0) {
      return filteredProducts.filter((p) => selectedIds.has(p.id));
    }
    return filteredProducts;
  }, [filteredProducts, selectedIds]);

  const stats = useMemo(() => {
    const prices = filteredProducts.map((p) => p.price).filter((n): n is number => n !== null);
    const avg = prices.length ? Math.round(prices.reduce((a, b) => a + b, 0) / prices.length) : 0;
    const maxDisc = filteredProducts.reduce((m, p) => Math.max(m, p.discountPercent || 0), 0);
    return { avg, maxDisc };
  }, [filteredProducts]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllFiltered = () => {
    setSelectedIds(new Set(filteredProducts.map((p) => p.id)));
  };

  const clearSelection = () => setSelectedIds(new Set());

  const removeProduct = (id: string) => {
    setProducts((prev) => prev.filter((p) => p.id !== id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };

  const handleExportPdf = async () => {
    if (exportTargets.length === 0) return;
    setErrorMsg(null);
    setExportingPdf(true);
    try {
      const csrf = await ensureCsrfToken();
      const res = await fetch("/api/shopee/export-pdf", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrf,
        },
        body: JSON.stringify({
          title: catalogTitle.trim() || "Shopee Product Catalog",
          products: exportTargets,
        }),
      });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || `PDF export failed (HTTP ${res.status})`);
      }
      const buf = await res.arrayBuffer();
      const blob = new Blob([buf], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${sanitizeFilename(catalogTitle, "shopee-catalog")}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      setStatusMsg(`ส่งออก PDF Catalog สำเร็จ (${exportTargets.length} รายการ)`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "ส่งออก PDF ไม่สำเร็จ");
    } finally {
      setExportingPdf(false);
    }
  };

  const handleExportCsv = () => {
    if (exportTargets.length === 0) return;
    const escCsv = (val: string | number | null | undefined) => {
      const s = val == null ? "" : String(val);
      return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const header = [
      "Title",
      "Price",
      "PriceText",
      "OriginalPrice",
      "DiscountPercent",
      "Sold",
      "Rating",
      "Location",
      "Section",
      "Image",
      "URL",
    ].join(",");
    const rows = exportTargets.map((p) =>
      [
        p.title,
        p.price ?? "",
        p.priceText,
        p.originalPriceText ?? "",
        p.discountPercent ?? "",
        p.soldText ?? "",
        p.rating ?? "",
        p.location ?? "",
        p.section,
        p.image ?? "",
        p.url,
      ]
        .map(escCsv)
        .join(",")
    );
    const csv = "\uFEFF" + [header, ...rows].join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${sanitizeFilename(catalogTitle, "shopee-products")}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  const handleExportJson = () => {
    if (exportTargets.length === 0) return;
    const blob = new Blob([JSON.stringify(exportTargets, null, 2)], {
      type: "application/json;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${sanitizeFilename(catalogTitle, "shopee-products")}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  const copyCommand = async () => {
    try {
      await navigator.clipboard.writeText(CHROME_CDP_CMD);
      setCopiedCmd(true);
      setTimeout(() => setCopiedCmd(false), 2000);
    } catch {
      // ignore
    }
  };

  return (
    <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-8 max-w-7xl">
      {/* Hero Banner */}
      <div className="mb-8 border-4 border-black bg-gradient-to-r from-orange-500 to-red-500 text-white p-6 shadow-[6px_6px_0px_0px_rgba(0,0,0,1)]">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 px-2.5 py-0.5 bg-black text-yellow-300 font-mono text-xs font-bold uppercase mb-2 rounded">
              <ShoppingBag className="w-3.5 h-3.5" /> Shopee Thailand · Local Studio
            </div>
            <h1 className="text-2xl sm:text-3xl font-black font-mono tracking-tight">
              Shopee Product Showcase &amp; PDF Catalog
            </h1>
            <p className="text-sm sm:text-base text-orange-50 mt-1 max-w-2xl">
              ดึงรายการสินค้าจากแท็บ Shopee ที่คุณเปิดไว้ใน Chrome (ไม่ Bypass / ไม่เก็บ Cookie) หรือผ่าน
              Shopee Affiliate Open API แล้วกรอง ค้นหา และส่งออกเป็น PDF Catalog / CSV / JSON ได้ทันที
            </p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <span className="px-3 py-1.5 bg-white text-black font-mono text-xs font-bold border-2 border-black shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]">
              {products.length} สินค้าในคลัง
            </span>
            <span
              className={`px-3 py-1.5 font-mono text-xs font-bold border-2 border-black shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] ${
                cdpReachable
                  ? "bg-green-300 text-black"
                  : cdpReachable === false
                  ? "bg-yellow-200 text-black"
                  : "bg-gray-200 text-black"
              }`}
            >
              {cdpReachable
                ? `Chrome CDP พร้อม (${openTabs.length} แท็บ Shopee)`
                : cdpReachable === false
                ? "ยังไม่พบ Chrome CDP :9222"
                : "กำลังตรวจสอบ Chrome CDP..."}
            </span>
          </div>
        </div>
      </div>

      {/* Source Selector Card */}
      <div className="border-4 border-black bg-white shadow-[6px_6px_0px_0px_rgba(0,0,0,1)] mb-8">
        {/* Source Tabs */}
        <div className="grid grid-cols-3 border-b-4 border-black font-mono text-xs sm:text-sm font-bold">
          <button
            type="button"
            onClick={() => setSourceTab("cdp")}
            className={`py-3.5 px-2 flex items-center justify-center gap-2 transition-colors ${
              sourceTab === "cdp"
                ? "bg-orange-100 text-orange-950"
                : "bg-white text-gray-600 hover:bg-gray-50"
            }`}
          >
            <Chrome className="w-4 h-4 shrink-0" />
            <span>Sync แท็บ Chrome ที่เปิดไว้</span>
          </button>
          <button
            type="button"
            onClick={() => setSourceTab("affiliate")}
            className={`py-3.5 px-2 flex items-center justify-center gap-2 border-l-4 border-r-4 border-black transition-colors ${
              sourceTab === "affiliate"
                ? "bg-purple-100 text-purple-950"
                : "bg-white text-gray-600 hover:bg-gray-50"
            }`}
          >
            <KeyRound className="w-4 h-4 shrink-0" />
            <span>Shopee Affiliate API</span>
          </button>
          <button
            type="button"
            onClick={() => setSourceTab("import")}
            className={`py-3.5 px-2 flex items-center justify-center gap-2 transition-colors ${
              sourceTab === "import"
                ? "bg-teal-100 text-teal-950"
                : "bg-white text-gray-600 hover:bg-gray-50"
            }`}
          >
            <Upload className="w-4 h-4 shrink-0" />
            <span>Import JSON / CSV</span>
          </button>
        </div>

        {/* Source Panel Content */}
        <div className="p-5 sm:p-6">
          {sourceTab === "cdp" && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
                <div className="md:col-span-5">
                  <label className="block text-xs font-mono font-bold uppercase mb-1.5 text-gray-700">
                    Local Chrome CDP Endpoint
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={cdpEndpoint}
                      onChange={(e) => setCdpEndpoint(e.target.value)}
                      placeholder="http://127.0.0.1:9222"
                      className="w-full h-11 px-3 font-mono text-sm border-2 border-black bg-white focus:outline-none focus:ring-2 focus:ring-orange-400"
                    />
                    <button
                      type="button"
                      onClick={() => checkOpenTabs()}
                      disabled={checkingTabs}
                      className="px-3 h-11 font-mono text-xs font-bold border-2 border-black bg-gray-100 hover:bg-gray-200 shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] shrink-0 inline-flex items-center gap-1.5"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${checkingTabs ? "animate-spin" : ""}`} />
                      เช็กแท็บ
                    </button>
                  </div>
                </div>

                <div className="md:col-span-4">
                  <label className="block text-xs font-mono font-bold uppercase mb-1.5 text-gray-700">
                    แท็บ shopee.co.th ที่พบ ({openTabs.length}/{cdpAllTabsCount})
                  </label>
                  <select
                    value={selectedTabUrl}
                    onChange={(e) => setSelectedTabUrl(e.target.value)}
                    disabled={openTabs.length === 0}
                    className="w-full h-11 px-3 font-mono text-xs sm:text-sm border-2 border-black bg-white disabled:bg-gray-100"
                  >
                    {openTabs.length === 0 ? (
                      <option value="">— ยังไม่พบแท็บ shopee.co.th ที่เปิดอยู่ —</option>
                    ) : (
                      openTabs.map((t) => (
                        <option key={t.id} value={t.url}>
                          {t.title.slice(0, 50)} ({t.url.replace(/^https?:\/\//, "").slice(0, 35)})
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div className="md:col-span-3">
                  <label className="block text-xs font-mono font-bold uppercase mb-1.5 text-gray-700">
                    การเลื่อนโหลดการ์ด (Scroll)
                  </label>
                  <select
                    value={scrollPasses}
                    onChange={(e) => setScrollPasses(Number(e.target.value))}
                    className="w-full h-11 px-3 font-mono text-xs sm:text-sm border-2 border-black bg-white"
                  >
                    <option value={0}>0 รอบ (อ่านเฉพาะที่เห็นทันที)</option>
                    <option value={2}>2 รอบ (แนะนำ · โหลดเพิ่มปานกลาง)</option>
                    <option value={5}>5 รอบ (โหลดการ์ดด้านล่างเยอะขึ้น)</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
                <label className="inline-flex items-center gap-2 text-xs sm:text-sm font-mono cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={appendMode}
                    onChange={(e) => setAppendMode(e.target.checked)}
                    className="w-4 h-4 accent-orange-600"
                  />
                  <span>สะสมต่อจากรายการเดิม (เปิดหลายหน้า Shopee แล้วดึงมารวมกัน)</span>
                </label>

                <button
                  type="button"
                  onClick={handleSyncFromTab}
                  disabled={syncing || openTabs.length === 0}
                  className="px-6 py-3 font-mono text-sm font-black border-4 border-black bg-orange-500 text-white hover:bg-orange-600 disabled:bg-gray-300 disabled:text-gray-600 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] active:translate-x-0.5 active:translate-y-0.5 active:shadow-none inline-flex items-center justify-center gap-2 transition-all"
                >
                  <RefreshCw className={`w-4 h-4 ${syncing ? "animate-spin" : ""}`} />
                  {syncing ? "กำลังดึงรายการสินค้าจากแท็บ..." : "ดึงสินค้าจากแท็บ Shopee"}
                </button>
              </div>

              {/* Collapsible CDP launch helper */}
              <div className="border-2 border-black bg-orange-50 rounded">
                <button
                  type="button"
                  onClick={() => setShowCdpHelp((v) => !v)}
                  className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-mono font-bold text-orange-950"
                >
                  <span>วิธีเปิด Chrome ให้เชื่อมต่อกับ PDFtion Local (สำหรับใช้งานบนเครื่องตัวเอง)</span>
                  {showCdpHelp ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </button>
                {showCdpHelp && (
                  <div className="px-4 pb-4 space-y-2 text-xs text-gray-800 border-t-2 border-orange-200 pt-3">
                    <p>
                      1. รันคำสั่งนี้ใน PowerShell เพื่อเปิด Chrome ปกติของคุณพร้อมพอร์ต local CDP (127.0.0.1:9222):
                    </p>
                    <div className="relative bg-gray-900 text-green-300 p-3 rounded font-mono text-[11px] overflow-x-auto pr-20">
                      <code>{CHROME_CDP_CMD}</code>
                      <button
                        type="button"
                        onClick={copyCommand}
                        className="absolute right-2 top-2 px-2 py-1 bg-white text-black font-bold rounded text-[10px] inline-flex items-center gap-1 hover:bg-gray-200"
                      >
                        {copiedCmd ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        {copiedCmd ? "Copied" : "Copy"}
                      </button>
                    </div>
                    <p>
                      2. ในหน้าต่าง Chrome นั้น ให้เปิดหน้าแรก Shopee, หน้าค้นหา, Flash Sale หรือหน้าร้านค้าที่คุณต้องการ (หากขึ้นหน้าล็อกอิน/ยืนยันตัวตน ให้ทำด้วยตัวเองใน Chrome ตามปกติ)
                    </p>
                    <p>
                      3. กลับมาหน้านี้ กด <strong>&quot;เช็กแท็บ&quot;</strong> แล้วกด <strong>&quot;ดึงสินค้าจากแท็บ Shopee&quot;</strong>
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}

          {sourceTab === "affiliate" && (
            <form onSubmit={handleAffiliateFetch} className="space-y-4">
              <div className="p-3 bg-purple-50 border-2 border-purple-200 text-xs text-purple-950 rounded">
                ใช้ <strong>Shopee Affiliate Open API (GraphQL · productOfferV2)</strong> อย่างเป็นทางการจาก{" "}
                <code>https://open-api.affiliate.shopee.co.th/graphql</code> (ต้องมี App ID และ Secret จากบัญชี Shopee Affiliate)
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-mono font-bold uppercase mb-1">App ID</label>
                  <input
                    type="text"
                    required
                    value={affAppId}
                    onChange={(e) => setAffAppId(e.target.value)}
                    placeholder="เช่น 173xxxxxxxx"
                    className="w-full h-11 px-3 font-mono text-sm border-2 border-black bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-mono font-bold uppercase mb-1">Secret Key</label>
                  <input
                    type="password"
                    required
                    value={affSecret}
                    onChange={(e) => setAffSecret(e.target.value)}
                    placeholder="••••••••••••••••"
                    className="w-full h-11 px-3 font-mono text-sm border-2 border-black bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-mono font-bold uppercase mb-1">คำค้นหา (Keyword)</label>
                  <input
                    type="text"
                    value={affKeyword}
                    onChange={(e) => setAffKeyword(e.target.value)}
                    placeholder="เช่น หูฟังไร้สาย, เก้าอี้เกมมิ่ง, กันแดด"
                    className="w-full h-11 px-3 font-mono text-sm border-2 border-black bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-mono font-bold uppercase mb-1">จำนวนสูงสุด (1–50)</label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={affLimit}
                    onChange={(e) => setAffLimit(Number(e.target.value))}
                    className="w-full h-11 px-3 font-mono text-sm border-2 border-black bg-white"
                  />
                </div>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex flex-wrap gap-4">
                  <label className="inline-flex items-center gap-2 text-xs font-mono cursor-pointer">
                    <input
                      type="checkbox"
                      checked={affRemember}
                      onChange={(e) => setAffRemember(e.target.checked)}
                      className="w-4 h-4 accent-purple-600"
                    />
                    <span>จำ App ID / Secret ในเบราว์เซอร์นี้</span>
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs font-mono cursor-pointer">
                    <input
                      type="checkbox"
                      checked={appendMode}
                      onChange={(e) => setAppendMode(e.target.checked)}
                      className="w-4 h-4 accent-purple-600"
                    />
                    <span>สะสมต่อจากรายการเดิม</span>
                  </label>
                </div>
                <button
                  type="submit"
                  disabled={affLoading}
                  className="px-6 py-3 font-mono text-sm font-black border-4 border-black bg-purple-600 text-white hover:bg-purple-700 disabled:bg-gray-300 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] inline-flex items-center justify-center gap-2"
                >
                  <Search className="w-4 h-4" />
                  {affLoading ? "กำลังเรียก Affiliate API..." : "ค้นหาสินค้าผ่าน Affiliate API"}
                </button>
              </div>
            </form>
          )}

          {sourceTab === "import" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-mono text-gray-700">
                  วาง JSON Array หรือ CSV (header: <code>title,price,discount,sold,rating,location,image,url</code>) หรืออัปโหลดไฟล์
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setImportText(SAMPLE_IMPORT_JSON)}
                    className="px-3 py-1.5 text-xs font-mono font-bold border-2 border-black bg-teal-100 hover:bg-teal-200 inline-flex items-center gap-1"
                  >
                    <Sparkles className="w-3.5 h-3.5" /> โหลดตัวอย่าง
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3 py-1.5 text-xs font-mono font-bold border-2 border-black bg-white hover:bg-gray-100 inline-flex items-center gap-1"
                  >
                    <Upload className="w-3.5 h-3.5" /> เลือกไฟล์ .json / .csv
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json,.csv,text/csv,application/json"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </div>
              </div>
              <textarea
                rows={6}
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                placeholder='[{"title": "ชื่อสินค้า", "price": 299, "discountPercent": 30, "image": "https://...", "url": "https://shopee.co.th/..."}]'
                className="w-full p-3 font-mono text-xs border-2 border-black bg-white focus:outline-none"
              />
              <div className="flex items-center justify-between">
                <label className="inline-flex items-center gap-2 text-xs font-mono cursor-pointer">
                  <input
                    type="checkbox"
                    checked={appendMode}
                    onChange={(e) => setAppendMode(e.target.checked)}
                    className="w-4 h-4 accent-teal-600"
                  />
                  <span>สะสมต่อจากรายการเดิม</span>
                </label>
                <button
                  type="button"
                  onClick={handleImportSubmit}
                  disabled={!importText.trim()}
                  className="px-6 py-2.5 font-mono text-sm font-black border-4 border-black bg-teal-600 text-white hover:bg-teal-700 disabled:bg-gray-300 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]"
                >
                  นำเข้าสินค้าเข้าสู่ Showcase
                </button>
              </div>
            </div>
          )}

          {/* Feedback Banners */}
          {statusMsg && (
            <div className="mt-4 p-3 border-2 border-green-700 bg-green-50 text-green-900 font-mono text-xs sm:text-sm font-bold flex items-center gap-2">
              <Check className="w-4 h-4 shrink-0" />
              <span>{statusMsg}</span>
            </div>
          )}
          {errorMsg && (
            <div className="mt-4 p-3 border-2 border-red-700 bg-red-50 text-red-900 font-mono text-xs sm:text-sm font-bold flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>
      </div>

      {/* KPI + Filter + Export Bar */}
      {products.length > 0 && (
        <div className="space-y-4 mb-6">
          {/* Stats */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono">
            <div className="border-2 border-black bg-white p-3 shadow-[3px_3px_0px_0px_rgba(0,0,0,1)]">
              <div className="text-[11px] text-gray-500 uppercase font-bold">แสดงผล / ทั้งหมด</div>
              <div className="text-xl font-black">
                {filteredProducts.length} <span className="text-sm text-gray-400">/ {products.length}</span>
              </div>
            </div>
            <div className="border-2 border-black bg-white p-3 shadow-[3px_3px_0px_0px_rgba(0,0,0,1)]">
              <div className="text-[11px] text-gray-500 uppercase font-bold">ที่เลือกส่งออก</div>
              <div className="text-xl font-black text-orange-600">
                {selectedIds.size > 0 ? `${selectedIds.size} รายการ` : "ทั้งหมดที่กรอง"}
              </div>
            </div>
            <div className="border-2 border-black bg-white p-3 shadow-[3px_3px_0px_0px_rgba(0,0,0,1)]">
              <div className="text-[11px] text-gray-500 uppercase font-bold">ราคาเฉลี่ย</div>
              <div className="text-xl font-black">฿{stats.avg.toLocaleString("th-TH")}</div>
            </div>
            <div className="border-2 border-black bg-white p-3 shadow-[3px_3px_0px_0px_rgba(0,0,0,1)]">
              <div className="text-[11px] text-gray-500 uppercase font-bold">ส่วนลดสูงสุด</div>
              <div className="text-xl font-black text-red-600">
                {stats.maxDisc > 0 ? `-${stats.maxDisc}%` : "—"}
              </div>
            </div>
          </div>

          {/* Filter Toolbar */}
          <div className="border-4 border-black bg-white p-4 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
              <div className="lg:col-span-4 relative">
                <Search className="w-4 h-4 absolute left-3 top-3 text-gray-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ค้นหาชื่อสินค้า / จังหวัด..."
                  className="w-full h-10 pl-9 pr-3 font-mono text-xs sm:text-sm border-2 border-black bg-white"
                />
              </div>
              <div className="lg:col-span-3 flex gap-2">
                <input
                  type="number"
                  value={minPrice}
                  onChange={(e) => setMinPrice(e.target.value)}
                  placeholder="฿ ต่ำสุด"
                  className="w-1/2 h-10 px-2.5 font-mono text-xs border-2 border-black bg-white"
                />
                <input
                  type="number"
                  value={maxPrice}
                  onChange={(e) => setMaxPrice(e.target.value)}
                  placeholder="฿ สูงสุด"
                  className="w-1/2 h-10 px-2.5 font-mono text-xs border-2 border-black bg-white"
                />
              </div>
              <div className="lg:col-span-3">
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortOption)}
                  className="w-full h-10 px-2.5 font-mono text-xs border-2 border-black bg-white"
                >
                  <option value="default">เรียงตามลำดับที่ดึงมา</option>
                  <option value="price-asc">ราคา: ต่ำ → สูง</option>
                  <option value="price-desc">ราคา: สูง → ต่ำ</option>
                  <option value="discount-desc">ส่วนลด %: มาก → น้อย</option>
                </select>
              </div>
              <div className="lg:col-span-2 flex gap-1.5">
                <button
                  type="button"
                  onClick={selectAllFiltered}
                  className="flex-1 h-10 px-2 font-mono text-[11px] font-bold border-2 border-black bg-gray-100 hover:bg-gray-200"
                  title="เลือกทั้งหมดที่กรอง"
                >
                  เลือกทั้งหมด
                </button>
                {selectedIds.size > 0 && (
                  <button
                    type="button"
                    onClick={clearSelection}
                    className="h-10 px-2 font-mono text-[11px] font-bold border-2 border-black bg-white hover:bg-gray-100"
                  >
                    ล้าง
                  </button>
                )}
              </div>
            </div>

            {/* Section Pills + Clear */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-gray-200">
              <div className="flex flex-wrap gap-1.5 font-mono text-xs">
                {["All", "Flash Sale", "Product", "Affiliate API", "Imported"].map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => setSectionFilter(sec)}
                    className={`px-2.5 py-1 border-2 border-black font-bold transition-colors ${
                      sectionFilter === sec
                        ? "bg-black text-white"
                        : "bg-white text-gray-800 hover:bg-gray-100"
                    }`}
                  >
                    {sec}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => {
                  setProducts([]);
                  setSelectedIds(new Set());
                  setStatusMsg(null);
                }}
                className="px-2.5 py-1 font-mono text-xs font-bold border-2 border-red-600 text-red-700 hover:bg-red-50 inline-flex items-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" /> ล้างคลังทั้งหมด
              </button>
            </div>

            {/* Export Row */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-3 border-t-2 border-black">
              <div className="flex items-center gap-2 flex-1">
                <FileText className="w-4 h-4 shrink-0 text-orange-600" />
                <input
                  type="text"
                  value={catalogTitle}
                  onChange={(e) => setCatalogTitle(e.target.value)}
                  placeholder="ชื่อหัวข้อ PDF Catalog"
                  className="w-full max-w-sm h-9 px-2.5 font-mono text-xs border-2 border-black bg-orange-50"
                />
              </div>
              <div className="flex flex-wrap gap-2 font-mono text-xs font-bold">
                <button
                  type="button"
                  onClick={handleExportPdf}
                  disabled={exportingPdf || exportTargets.length === 0}
                  className="px-4 py-2 border-2 border-black bg-orange-500 text-white hover:bg-orange-600 disabled:bg-gray-300 shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] inline-flex items-center gap-1.5"
                >
                  <Download className="w-4 h-4" />
                  {exportingPdf
                    ? "กำลังสร้าง PDF..."
                    : `Export PDF Catalog (${exportTargets.length})`}
                </button>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  disabled={exportTargets.length === 0}
                  className="px-3 py-2 border-2 border-black bg-green-100 text-green-950 hover:bg-green-200 shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] inline-flex items-center gap-1.5"
                >
                  <FileSpreadsheet className="w-4 h-4" /> CSV (Excel)
                </button>
                <button
                  type="button"
                  onClick={handleExportJson}
                  disabled={exportTargets.length === 0}
                  className="px-3 py-2 border-2 border-black bg-blue-100 text-blue-950 hover:bg-blue-200 shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] inline-flex items-center gap-1.5"
                >
                  <FileJson className="w-4 h-4" /> JSON
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Product Grid */}
      {filteredProducts.length > 0 ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
          {filteredProducts.map((p) => {
            const isSelected = selectedIds.has(p.id);
            const imgBroken = !p.image || brokenImages.has(p.id);
            return (
              <div
                key={p.id}
                className={`group flex flex-col border-4 bg-white transition-all ${
                  isSelected
                    ? "border-orange-600 shadow-[5px_5px_0px_0px_rgba(234,88,12,1)]"
                    : "border-black shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] hover:-translate-y-0.5"
                }`}
              >
                {/* Thumbnail */}
                <div className="relative aspect-square bg-gray-100 border-b-2 border-black overflow-hidden">
                  {!imgBroken ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={p.image!}
                      alt={p.title}
                      referrerPolicy="no-referrer"
                      loading="lazy"
                      onError={() =>
                        setBrokenImages((prev) => new Set(prev).add(p.id))
                      }
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center text-gray-400 text-xs font-mono p-3 text-center">
                      <ShoppingBag className="w-8 h-8 mb-1 opacity-40" />
                      <span>No Preview</span>
                    </div>
                  )}

                  {/* Select checkbox */}
                  <button
                    type="button"
                    onClick={() => toggleSelect(p.id)}
                    aria-label="Select product"
                    className="absolute top-2 left-2 p-1 bg-white/95 border-2 border-black rounded shadow-sm hover:bg-orange-100"
                  >
                    {isSelected ? (
                      <CheckSquare className="w-4 h-4 text-orange-600" />
                    ) : (
                      <Square className="w-4 h-4 text-gray-600" />
                    )}
                  </button>

                  {/* Discount badge */}
                  {p.discountPercent ? (
                    <span className="absolute top-2 right-2 px-1.5 py-0.5 bg-yellow-300 text-red-700 font-mono text-[11px] font-black border-2 border-black">
                      -{p.discountPercent}%
                    </span>
                  ) : null}

                  {/* Section tag */}
                  <span
                    className={`absolute bottom-2 left-2 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white border border-black ${
                      p.section === "Flash Sale"
                        ? "bg-red-600"
                        : p.section === "Affiliate API"
                        ? "bg-purple-600"
                        : p.section === "Imported"
                        ? "bg-teal-600"
                        : "bg-orange-600"
                    }`}
                  >
                    {p.section}
                  </span>
                </div>

                {/* Details */}
                <div className="p-3 flex flex-col flex-grow gap-2">
                  <h3
                    className="text-xs sm:text-sm font-semibold text-gray-900 line-clamp-2 min-h-[2.5rem] leading-snug"
                    title={p.title}
                  >
                    {p.title}
                  </h3>

                  <div className="flex items-baseline gap-2 flex-wrap">
                    <span className="text-base sm:text-lg font-black font-mono text-[#ee4d2d]">
                      {p.priceText}
                    </span>
                    {p.originalPriceText && (
                      <span className="text-[11px] font-mono text-gray-400 line-through">
                        {p.originalPriceText}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-gray-600 mt-auto">
                    {p.rating && (
                      <span className="inline-flex items-center gap-0.5 font-mono font-bold text-amber-600">
                        <Star className="w-3 h-3 fill-amber-400 text-amber-500" /> {p.rating}
                      </span>
                    )}
                    {p.soldText && (
                      <span className="inline-flex items-center gap-0.5">
                        <Tag className="w-3 h-3 text-gray-400" /> {p.soldText}
                      </span>
                    )}
                    {p.location && (
                      <span className="inline-flex items-center gap-0.5 truncate max-w-full">
                        <MapPin className="w-3 h-3 text-gray-400 shrink-0" /> {p.location}
                      </span>
                    )}
                  </div>

                  <div className="pt-2 border-t border-gray-200 flex items-center justify-between gap-2">
                    <a
                      href={p.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 py-1.5 px-2 text-center font-mono text-[11px] font-bold border-2 border-black bg-orange-100 text-orange-950 hover:bg-orange-200 inline-flex items-center justify-center gap-1"
                    >
                      เปิด Shopee <ExternalLink className="w-3 h-3" />
                    </a>
                    <button
                      type="button"
                      onClick={() => removeProduct(p.id)}
                      title="ลบออกจากการ์ด"
                      className="p-1.5 border-2 border-black bg-white hover:bg-red-100 text-gray-600 hover:text-red-700"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="border-4 border-dashed border-gray-400 bg-white p-12 text-center font-mono">
          <ShoppingBag className="w-12 h-12 mx-auto text-orange-400 mb-3" />
          <p className="text-base font-bold text-gray-800">
            {products.length === 0
              ? "ยังไม่มีสินค้าใน Showcase"
              : "ไม่พบสินค้าที่ตรงกับเงื่อนไขการกรอง"}
          </p>
          <p className="text-xs text-gray-500 mt-1">
            {products.length === 0
              ? 'กดปุ่ม "ดึงสินค้าจากแท็บ Shopee" ด้านบน หรือสลับไปที่แท็บ Affiliate API / Import JSON'
              : "ลองล้างคำค้นหาหรือปรับช่วงราคาใหม่อีกครั้ง"}
          </p>
        </div>
      )}
    </div>
  );
}
