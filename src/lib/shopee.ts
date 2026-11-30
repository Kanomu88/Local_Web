import crypto from "crypto";
import puppeteer from "puppeteer-core";

export interface ShopeeProduct {
  id: string;
  itemId: string | null;
  shopId: string | null;
  title: string;
  price: number | null;
  priceText: string;
  originalPriceText: string | null;
  discountPercent: number | null;
  soldText: string | null;
  rating: string | null;
  location: string | null;
  image: string | null;
  url: string;
  section: "Flash Sale" | "Product" | "Affiliate API" | "Imported";
}

export interface OpenBrowserTab {
  id: string;
  title: string;
  url: string;
}

function validateLocalCdpEndpoint(raw: string): string {
  const trimmed = (raw || "http://127.0.0.1:9222").trim().replace(/\/+$/, "");
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Invalid CDP endpoint URL.");
  }
  const host = parsed.hostname.toLowerCase();
  if (host !== "127.0.0.1" && host !== "localhost") {
    throw new Error("Only local loopback CDP endpoints (127.0.0.1 / localhost) are permitted.");
  }
  return `${parsed.protocol}//${parsed.host}`;
}

export async function listOpenShopeeTabs(cdpEndpoint = "http://127.0.0.1:9222"): Promise<{
  reachable: boolean;
  tabs: OpenBrowserTab[];
  allTabsCount: number;
  error?: string;
}> {
  const base = validateLocalCdpEndpoint(cdpEndpoint);
  try {
    const res = await fetch(`${base}/json/list`, {
      signal: AbortSignal.timeout(4000),
      cache: "no-store",
    });
    if (!res.ok) {
      return { reachable: false, tabs: [], allTabsCount: 0, error: `HTTP ${res.status}` };
    }
    const list = (await res.json()) as Array<{
      id?: string;
      type?: string;
      title?: string;
      url?: string;
    }>;
    const pages = list.filter((t) => t.type === "page" && t.url);
    const shopeeTabs = pages
      .filter((t) => (t.url || "").includes("shopee.co.th"))
      .map((t) => ({
        id: String(t.id || ""),
        title: String(t.title || t.url || "Shopee Tab"),
        url: String(t.url || ""),
      }));
    return { reachable: true, tabs: shopeeTabs, allTabsCount: pages.length };
  } catch {
    return {
      reachable: false,
      tabs: [],
      allTabsCount: 0,
      error: "Cannot reach local Chrome CDP at " + base,
    };
  }
}

export async function readProductsFromOpenShopeeTab(params: {
  cdpEndpoint?: string;
  targetUrl?: string;
  scrollPasses?: number;
}): Promise<{
  tabUrl: string;
  tabTitle: string;
  products: ShopeeProduct[];
}> {
  const base = validateLocalCdpEndpoint(params.cdpEndpoint || "http://127.0.0.1:9222");
  const scrollPasses = Math.max(0, Math.min(6, Number(params.scrollPasses ?? 2)));

  const browser = await puppeteer.connect({
    browserURL: base,
    defaultViewport: null,
  });

  try {
    const pages = await browser.pages();
    const shopeePages = pages.filter((p) => p.url().includes("shopee.co.th"));
    const page =
      (params.targetUrl
        ? shopeePages.find((p) => p.url() === params.targetUrl)
        : undefined) || shopeePages[0];

    if (!page) {
      throw new Error(
        "No open shopee.co.th tab found in your Chrome window. Please open https://shopee.co.th/ in Chrome first."
      );
    }

    const currentUrl = page.url();
    if (
      currentUrl.includes("/verify/") ||
      currentUrl.includes("/buyer/login") ||
      currentUrl.includes("captcha")
    ) {
      throw new Error(
        "The open Shopee tab is currently on a verification or login page. Please complete it directly in your Chrome window, then click Sync again."
      );
    }

    // Optional gentle scroll to let lazy-loaded product cards & images render
    if (scrollPasses > 0) {
      for (let i = 1; i <= scrollPasses; i++) {
        if (page.url().includes("/verify/") || page.url().includes("/buyer/login")) {
          break;
        }
        await page.evaluate(
          (stepIndex, totalSteps) => {
            const maxY = Math.max(0, document.body.scrollHeight - window.innerHeight);
            const targetY = Math.round((maxY * stepIndex) / totalSteps);
            window.scrollTo({ top: targetY, behavior: "instant" });
          },
          i,
          scrollPasses
        );
        await new Promise((r) => setTimeout(r, 900));
      }
      await page.evaluate(() => {
        window.scrollTo({ top: 0, behavior: "instant" });
      });
      await new Promise((r) => setTimeout(r, 350));
    }

    const tabTitle = await page.title();
    const tabUrl = page.url();

    const rawProducts = await page.evaluate(() => {
      const results: Array<{
        id: string;
        itemId: string | null;
        shopId: string | null;
        title: string;
        price: number | null;
        priceText: string;
        originalPriceText: string | null;
        discountPercent: number | null;
        soldText: string | null;
        rating: string | null;
        location: string | null;
        image: string | null;
        url: string;
        section: "Flash Sale" | "Product";
      }> = [];

      const seen = new Set<string>();

      const cleanImgUrl = (u: string) => u.replace(/_tn(\.[a-z]+)?$/i, "");

      // Shopee overlay/badge prefixes (e.g. Super Brand Day frame `sg-11134004-`, Mall badges)
      const isLikelyOverlay = (u: string) =>
        /11134004-|11134259-|shopee-pcmall-live|flashsale\//i.test(u);

      const collectCardImages = (root: Element): string[] => {
        const candidates: string[] = [];
        // 1. Check <img> elements (prefer larger square product images, skip tiny badges)
        const imgs = Array.from(root.querySelectorAll("img"));
        for (const img of imgs) {
          const src = img.getAttribute("src") || img.getAttribute("data-src") || "";
          if (!src.includes("susercontent.com/file/")) continue;
          const w = img.naturalWidth || img.clientWidth || 0;
          const h = img.naturalHeight || img.clientHeight || 0;
          if ((w > 0 && w < 50) || (h > 0 && h < 50)) continue;
          candidates.push(cleanImgUrl(src));
        }
        // 2. Check CSS background-image divs (Flash Sale cards use 170x170 divs; product photo is AFTER the promo frame overlay!)
        const styled = Array.from(root.querySelectorAll("[style*='background-image']"));
        for (const el of styled) {
          const styleAttr = el.getAttribute("style") || "";
          const m = styleAttr.match(
            /url\((?:"|'|&quot;)?(https:\/\/[^)"']+susercontent\.com\/file\/[^)"']+)(?:"|'|&quot;)?\)/i
          );
          if (!m) continue;
          const rectH = el.clientHeight || 0;
          if (rectH > 0 && rectH < 50) continue;
          candidates.push(cleanImgUrl(m[1]));
        }
        return Array.from(new Set(candidates));
      };

      const extractBestImage = (candidates: string[]): string | null => {
        if (candidates.length === 0) return null;
        const nonOverlays = candidates.filter((u) => !isLikelyOverlay(u));
        if (nonOverlays.length > 0) {
          // Product photo is typically rendered as the last non-overlay layer
          return nonOverlays[nonOverlays.length - 1];
        }
        return null;
      };

      const parsePriceNum = (txt: string): number | null => {
        const clean = txt.replace(/[^\d.]/g, "");
        const n = parseFloat(clean);
        return isFinite(n) && n > 0 ? n : null;
      };

      const anchors = Array.from(document.querySelectorAll<HTMLAnchorElement>("a[href]"));

      for (const a of anchors) {
        const hrefRaw = a.getAttribute("href") || "";
        if (!hrefRaw || hrefRaw === "#") continue;

        const isFlashSale = hrefRaw.includes("flash_sale?fromItem=");
        const itemMatch = hrefRaw.match(/-i\.(\d+)\.(\d+)/) || hrefRaw.match(/\/product\/(\d+)\/(\d+)/);
        const isProductLink = Boolean(isFlashSale || itemMatch);
        if (!isProductLink) continue;

        const absUrl = hrefRaw.startsWith("http")
          ? hrefRaw
          : `https://shopee.co.th${hrefRaw.startsWith("/") ? "" : "/"}${hrefRaw}`;

        const text = (a.innerText || "").replace(/\s+/g, " ").trim();
        const aria = (a.getAttribute("aria-label") || "").trim();

        let itemId: string | null = null;
        let shopId: string | null = null;
        if (itemMatch) {
          shopId = itemMatch[1];
          itemId = itemMatch[2];
        } else {
          const mFrom = hrefRaw.match(/fromItem=(\d+)/);
          if (mFrom) itemId = mFrom[1];
        }

        const dedupeKey = itemId ? `${isFlashSale ? "fs" : "p"}-${itemId}` : absUrl;
        if (seen.has(dedupeKey)) continue;

        // Extract Title
        let title = "";
        if (isFlashSale && aria) {
          title = aria
            .replace(/\s*(?:SBD\s+)?promotion\s+off\s+\d+%.*$/i, "")
            .replace(/\s*current\s+price\s+฿.*$/i, "")
            .replace(/\s*click,\s*enter\s+flash\s+sale.*$/i, "")
            .trim();
        }
        if (!title) {
          // Look for line-clamp / title text node inside card
          const lines = (a.innerText || "")
            .split("\n")
            .map((l) => l.trim())
            .filter(
              (l) =>
                l.length >= 6 &&
                !l.startsWith("฿") &&
                !/^-\d+%$/.test(l) &&
                !/^\d+%\s*ลด$/.test(l) &&
                !/^ขายแล้ว/.test(l) &&
                !/^ขายดี$/.test(l) &&
                !/^จังหวัด/.test(l) &&
                !/^Mall$/i.test(l) &&
                !/^ร้านแนะนำ/.test(l)
            );
          title = lines[0] || aria || "";
        }

        // Extract Price
        const priceMatches: string[] = Array.from((text + " " + aria).match(/฿\s*([\d,]+(?:\.\d{1,2})?)/g) || []);
        let priceText = "";
        let originalPriceText: string | null = null;
        if (priceMatches.length >= 2 && !isFlashSale) {
          // Sometimes original price appears before/after current price; pick lowest as current
          const nums = priceMatches.map((p) => ({ raw: p.replace(/\s+/g, ""), val: parsePriceNum(p) || 0 }));
          nums.sort((x, y) => x.val - y.val);
          const first = nums[0];
          const last = nums[nums.length - 1];
          if (first) priceText = first.raw;
          if (first && last && last.val > first.val) {
            originalPriceText = last.raw;
          }
        } else if (priceMatches[0]) {
          priceText = priceMatches[0].replace(/\s+/g, "");
        }

        if (!title || !priceText) continue;

        // Discount %
        const discMatch = (text + " " + aria).match(/(?:off\s+|-)(\d{1,2})%|(\d{1,2})%\s*ลด/i);
        const discountPercent = discMatch ? parseInt(discMatch[1] || discMatch[2], 10) : null;

        // Sold text
        const soldMatch = text.match(/ขายแล้ว\s*[\d.,]+\s*(?:พัน|หมื่น|แสน|ล้าน)?\s*ชิ้น?|ขายดี|กำลังขายดี/);
        const soldText = soldMatch ? soldMatch[0] : null;

        // Rating
        const ratingMatch = text.match(/\b([345]\.\d)\b/);
        const rating = ratingMatch ? ratingMatch[1] : null;

        // Location
        const locMatch = text.match(/จังหวัด[^\s฿]+|ต่างประเทศ|กรุงเทพมหานคร/);
        const location = locMatch ? locMatch[0] : null;

        const image = extractBestImage(collectCardImages(a));

        seen.add(dedupeKey);
        results.push({
          id: dedupeKey,
          itemId,
          shopId,
          title,
          price: parsePriceNum(priceText),
          priceText,
          originalPriceText,
          discountPercent,
          soldText,
          rating,
          location,
          image,
          url: absUrl,
          section: isFlashSale ? "Flash Sale" : "Product",
        });
      }

      return results;
    });

    return {
      tabUrl,
      tabTitle,
      products: rawProducts,
    };
  } finally {
    browser.disconnect();
  }
}

/**
 * Official Shopee Affiliate Open API (GraphQL) client.
 */
export async function queryShopeeAffiliateApi(params: {
  appId: string;
  secret: string;
  keyword: string;
  limit?: number;
}): Promise<ShopeeProduct[]> {
  const appId = params.appId.trim();
  const secret = params.secret.trim();
  const keyword = params.keyword.trim();
  const limit = Math.min(50, Math.max(1, Number(params.limit || 20)));

  if (!appId || !secret) {
    throw new Error("Both Shopee Affiliate App ID and Secret are required.");
  }

  const query = `
    query ProductOffer($keyword: String, $limit: Int) {
      productOfferV2(keyword: $keyword, limit: $limit, sortType: 2) {
        nodes {
          itemId
          shopId
          productName
          priceMin
          priceMax
          priceDiscountRate
          sales
          ratingStar
          imageUrl
          productLink
          offerLink
          shopName
        }
      }
    }
  `;

  const payload = JSON.stringify({ query, variables: { keyword, limit } });
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = crypto
    .createHash("sha256")
    .update(`${appId}${timestamp}${payload}${secret}`)
    .digest("hex");

  const res = await fetch("https://open-api.affiliate.shopee.co.th/graphql", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `SHA256 Credential=${appId}, Timestamp=${timestamp}, Signature=${signature}`,
    },
    body: payload,
    signal: AbortSignal.timeout(15_000),
  });

  if (!res.ok) {
    throw new Error(`Shopee Affiliate API returned HTTP ${res.status}`);
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const json = (await res.json()) as Record<string, any>;
  if (json.errors?.length) {
    throw new Error(json.errors[0].message || "Shopee Affiliate API error");
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const nodes: Array<Record<string, any>> = json?.data?.productOfferV2?.nodes || [];
  return nodes.map((n, idx) => {
    const pMin = Number(n.priceMin || 0);
    return {
      id: `aff-${n.itemId || idx}`,
      itemId: n.itemId ? String(n.itemId) : null,
      shopId: n.shopId ? String(n.shopId) : null,
      title: String(n.productName || "Product"),
      price: pMin || null,
      priceText: pMin ? `฿${pMin.toLocaleString("th-TH")}` : "฿0",
      originalPriceText: null,
      discountPercent: typeof n.priceDiscountRate === "number" ? n.priceDiscountRate : null,
      soldText: typeof n.sales === "number" ? `ขายแล้ว ${n.sales.toLocaleString("th-TH")}` : null,
      rating: n.ratingStar ? String(n.ratingStar) : null,
      location: n.shopName ? String(n.shopName) : null,
      image: n.imageUrl ? String(n.imageUrl) : null,
      url: String(n.offerLink || n.productLink || "https://shopee.co.th/"),
      section: "Affiliate API",
    };
  });
}
