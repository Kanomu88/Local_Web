import hljs from "highlight.js";
import katex from "katex";
import { extractNotionPageId, toNotionUuid } from "./utils";
import { getBrowser } from "./browser";

export interface ExtractedNotionPage {
  pageId: string;
  title: string;
  bodyHtml: string;
  linkedUrls: string[];
  method: "notion-api-v3" | "chromium-fallback";
}

interface NotionBlock {
  id: string;
  type: string;
  properties?: Record<string, unknown[]>;
  content?: string[];
  format?: Record<string, unknown>;
  parent_id?: string;
}

type Decoration = [string, Array<Array<string>>?];

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderKatexSafe(tex: string, displayMode: boolean): string {
  try {
    return katex.renderToString(tex, {
      displayMode,
      throwOnError: false,
      strict: false,
    });
  } catch {
    return `<span class="equation-fallback">${escapeHtml(tex)}</span>`;
  }
}

const NOTION_COLOR_MAP: Record<string, string> = {
  gray: "color:#787774",
  brown: "color:#9f6b53",
  orange: "color:#d9730d",
  yellow: "color:#cb912f",
  teal: "color:#448361",
  green: "color:#448361",
  blue: "color:#337ea9",
  purple: "color:#9065b0",
  pink: "color:#c14c8a",
  red: "color:#d44c47",
  gray_background: "background-color:rgba(120,119,116,0.16);padding:0 3px;border-radius:3px",
  brown_background: "background-color:rgba(159,107,83,0.16);padding:0 3px;border-radius:3px",
  orange_background: "background-color:rgba(217,115,13,0.16);padding:0 3px;border-radius:3px",
  yellow_background: "background-color:rgba(203,145,47,0.2);padding:0 3px;border-radius:3px",
  teal_background: "background-color:rgba(68,131,97,0.16);padding:0 3px;border-radius:3px",
  green_background: "background-color:rgba(68,131,97,0.16);padding:0 3px;border-radius:3px",
  blue_background: "background-color:rgba(51,126,169,0.16);padding:0 3px;border-radius:3px",
  purple_background: "background-color:rgba(144,101,176,0.16);padding:0 3px;border-radius:3px",
  pink_background: "background-color:rgba(193,76,138,0.16);padding:0 3px;border-radius:3px",
  red_background: "background-color:rgba(212,76,71,0.16);padding:0 3px;border-radius:3px",
};

function renderRichText(rawProp: unknown, linkedUrls: Set<string>, baseOrigin: string): string {
  if (!Array.isArray(rawProp)) return "";
  return (rawProp as Decoration[])
    .map((segment) => {
      if (!Array.isArray(segment)) return "";
      const [text, decorations] = segment;
      if (typeof text !== "string") return "";

      let html = escapeHtml(text).replace(/\n/g, "<br/>");
      if (!Array.isArray(decorations)) return html;

      for (const dec of decorations) {
        if (!Array.isArray(dec) || !dec.length) continue;
        const [kind, arg] = dec;
        switch (kind) {
          case "b":
            html = `<strong>${html}</strong>`;
            break;
          case "i":
            html = `<em>${html}</em>`;
            break;
          case "s":
            html = `<del>${html}</del>`;
            break;
          case "_":
            html = `<u>${html}</u>`;
            break;
          case "c":
            html = `<code class="inline-code">${html}</code>`;
            break;
          case "e":
            if (typeof arg === "string") {
              html = `<span class="notion-inline-equation">${renderKatexSafe(arg, false)}</span>`;
            }
            break;
          case "h":
            if (typeof arg === "string" && NOTION_COLOR_MAP[arg]) {
              html = `<span style="${NOTION_COLOR_MAP[arg]}">${html}</span>`;
            }
            break;
          case "a":
            if (typeof arg === "string") {
              const href = arg.startsWith("/") ? `${baseOrigin}${arg}` : arg;
              if (href.includes("notion.")) linkedUrls.add(href);
              html = `<a href="${escapeHtml(href)}">${html}</a>`;
            }
            break;
          case "p":
            if (typeof arg === "string") {
              const cleanId = arg.replace(/-/g, "");
              const pageUrl = `${baseOrigin}/${cleanId}`;
              linkedUrls.add(pageUrl);
              html = `<a href="${escapeHtml(pageUrl)}">${html === "\u2023" ? "Linked Page" : html}</a>`;
            }
            break;
        }
      }
      return html;
    })
    .join("");
}

function plainTextFromProp(rawProp: unknown): string {
  if (!Array.isArray(rawProp)) return "";
  return (rawProp as Decoration[])
    .map((seg) => (Array.isArray(seg) && typeof seg[0] === "string" ? seg[0] : ""))
    .join("")
    .trim();
}

function resolveNotionImageUrl(url: string, blockId: string): string {
  if (!url) return "";
  if (url.startsWith("data:")) return url;
  if (url.startsWith("/images/")) return `https://www.notion.so${url}`;
  if (url.includes("amazonaws.com") || url.startsWith("attachment:")) {
    return `https://www.notion.so/image/${encodeURIComponent(url)}?table=block&id=${encodeURIComponent(blockId)}&cache=v2`;
  }
  return url;
}

async function fetchNotionApiV3(
  pageId: string,
  originHint?: string
): Promise<ExtractedNotionPage | null> {
  const uuid = toNotionUuid(pageId);
  const endpoints = [
    originHint ? `${originHint}/api/v3/loadPageChunk` : null,
    "https://www.notion.so/api/v3/loadPageChunk",
  ].filter(Boolean) as string[];

  let recordMap: { block?: Record<string, { value?: NotionBlock }> } | null = null;
  let usedOrigin = originHint || "https://www.notion.so";

  for (const endpoint of endpoints) {
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        },
        body: JSON.stringify({
          pageId: uuid,
          limit: 100,
          cursor: { stack: [] },
          chunkNumber: 0,
          verticalColumns: false,
        }),
        signal: AbortSignal.timeout(12_000),
      });
      if (!res.ok) continue;
      const json = (await res.json()) as {
        recordMap?: { block?: Record<string, { value?: NotionBlock }> };
      };
      if (json?.recordMap?.block && Object.keys(json.recordMap.block).length > 0) {
        recordMap = json.recordMap;
        usedOrigin = new URL(endpoint).origin;
        break;
      }
    } catch {
      // try next endpoint
    }
  }

  if (!recordMap?.block) return null;

  const blocks = new Map<string, NotionBlock>();
  for (const [id, entry] of Object.entries(recordMap.block)) {
    // Handle both { value: { id, ... } } and { value: { value: { id, ... } } } (Notion v3 space-wrapped format)
    const raw = entry?.value as unknown as Record<string, unknown> | undefined;
    const block = (raw?.value && typeof raw.value === "object" ? raw.value : raw) as
      | NotionBlock
      | undefined;
    if (block?.id) blocks.set(block.id, block);
    else if (block) blocks.set(id, { ...block, id });
  }

  const root = blocks.get(uuid);
  if (!root || !root.content || root.content.length === 0) {
    return null;
  }

  const title = plainTextFromProp(root.properties?.title) || `Notion Page ${pageId.slice(0, 8)}`;
  const linkedUrls = new Set<string>();

  function renderBlockList(ids: string[] | undefined): string {
    if (!ids || ids.length === 0) return "";
    const out: string[] = [];
    let i = 0;

    while (i < ids.length) {
      const b = blocks.get(ids[i]);
      if (!b) {
        i++;
        continue;
      }

      // Group consecutive bulleted lists
      if (b.type === "bulleted_list") {
        const items: string[] = [];
        while (i < ids.length && blocks.get(ids[i])?.type === "bulleted_list") {
          const item = blocks.get(ids[i])!;
          const inner = renderRichText(item.properties?.title, linkedUrls, usedOrigin);
          const nested = renderBlockList(item.content);
          items.push(`<li>${inner}${nested}</li>`);
          i++;
        }
        out.push(`<ul>${items.join("")}</ul>`);
        continue;
      }

      // Group consecutive numbered lists
      if (b.type === "numbered_list") {
        const items: string[] = [];
        while (i < ids.length && blocks.get(ids[i])?.type === "numbered_list") {
          const item = blocks.get(ids[i])!;
          const inner = renderRichText(item.properties?.title, linkedUrls, usedOrigin);
          const nested = renderBlockList(item.content);
          items.push(`<li>${inner}${nested}</li>`);
          i++;
        }
        out.push(`<ol>${items.join("")}</ol>`);
        continue;
      }

      out.push(renderSingleBlock(b));
      i++;
    }
    return out.join("\n");
  }

  function renderSingleBlock(block: NotionBlock): string {
    const props = block.properties || {};
    const fmt = block.format || {};
    const textHtml = renderRichText(props.title, linkedUrls, usedOrigin);
    const childrenHtml = renderBlockList(block.content);

    switch (block.type) {
      case "header":
        return `<h1>${textHtml}</h1>${childrenHtml}`;
      case "sub_header":
        return `<h2>${textHtml}</h2>${childrenHtml}`;
      case "sub_sub_header":
        return `<h3>${textHtml}</h3>${childrenHtml}`;
      case "text":
        if (!textHtml && !childrenHtml) return `<p class="empty-line">&nbsp;</p>`;
        return `<p>${textHtml}</p>${childrenHtml ? `<div class="indent">${childrenHtml}</div>` : ""}`;
      case "quote":
        return `<blockquote><p>${textHtml}</p>${childrenHtml}</blockquote>`;
      case "callout": {
        const icon = typeof fmt.page_icon === "string" ? fmt.page_icon : "💡";
        const iconHtml = icon.startsWith("http")
          ? `<img src="${escapeHtml(icon)}" class="callout-icon-img" alt="" />`
          : `<span class="callout-icon">${escapeHtml(icon)}</span>`;
        return `<div class="callout">${iconHtml}<div class="callout-body"><p>${textHtml}</p>${childrenHtml}</div></div>`;
      }
      case "to_do": {
        const checked = Array.isArray(props.checked) && (props.checked[0] as string[])?.[0] === "Yes";
        return `<div class="todo-item"><span class="todo-box ${checked ? "checked" : ""}">${checked ? "✓" : ""}</span><span class="${checked ? "todo-done" : ""}">${textHtml}</span>${childrenHtml}</div>`;
      }
      case "toggle":
        return `<div class="toggle-block"><div class="toggle-summary">▸ ${textHtml}</div>${childrenHtml ? `<div class="toggle-content">${childrenHtml}</div>` : ""}</div>`;
      case "divider":
        return `<hr />`;
      case "code": {
        const codeText = plainTextFromProp(props.title);
        const langRaw = plainTextFromProp(props.language).toLowerCase();
        const lang = langRaw === "plain text" ? "" : langRaw;
        let highlighted = escapeHtml(codeText);
        try {
          if (lang && hljs.getLanguage(lang)) {
            highlighted = hljs.highlight(codeText, { language: lang }).value;
          } else if (codeText.trim()) {
            highlighted = hljs.highlightAuto(codeText).value;
          }
        } catch {
          // keep escaped
        }
        const caption = renderRichText(props.caption, linkedUrls, usedOrigin);
        return `<pre class="code-block"><code class="hljs ${lang ? `language-${escapeHtml(lang)}` : ""}">${highlighted}</code></pre>${caption ? `<div class="caption">${caption}</div>` : ""}`;
      }
      case "equation": {
        const expr = plainTextFromProp(props.title);
        return `<div class="notion-block-equation">${renderKatexSafe(expr, true)}</div>`;
      }
      case "image": {
        const rawSrc =
          plainTextFromProp(props.source) ||
          (typeof fmt.display_source === "string" ? fmt.display_source : "");
        const src = resolveNotionImageUrl(rawSrc, block.id);
        const caption = renderRichText(props.caption, linkedUrls, usedOrigin);
        if (!src) return "";
        return `<figure class="notion-image"><img src="${escapeHtml(src)}" alt="${escapeHtml(plainTextFromProp(props.caption))}" />${caption ? `<figcaption>${caption}</figcaption>` : ""}</figure>`;
      }
      case "bookmark": {
        const link = plainTextFromProp(props.link);
        const bTitle = plainTextFromProp(props.title) || link;
        const bDesc = plainTextFromProp(props.description);
        if (link.includes("notion.")) linkedUrls.add(link);
        return `<div class="bookmark"><a href="${escapeHtml(link)}"><div class="bookmark-title">${escapeHtml(bTitle)}</div>${bDesc ? `<div class="bookmark-desc">${escapeHtml(bDesc)}</div>` : ""}<div class="bookmark-url">${escapeHtml(link)}</div></a></div>`;
      }
      case "table": {
        const colOrder = Array.isArray(fmt.table_block_column_order)
          ? (fmt.table_block_column_order as string[])
          : [];
        const hasColHeader = Boolean(fmt.table_block_column_header);
        const rowIds = block.content || [];
        const rowsHtml = rowIds
          .map((rid, rowIdx) => {
            const rb = blocks.get(rid);
            if (!rb) return "";
            const rp = rb.properties || {};
            const cols = colOrder.length > 0 ? colOrder : Object.keys(rp);
            const tag = hasColHeader && rowIdx === 0 ? "th" : "td";
            const cells = cols
              .map((colKey) => `<${tag}>${renderRichText(rp[colKey], linkedUrls, usedOrigin)}</${tag}>`)
              .join("");
            return `<tr>${cells}</tr>`;
          })
          .join("");
        return `<div class="table-wrap"><table>${rowsHtml}</table></div>`;
      }
      case "column_list": {
        const cols = (block.content || [])
          .map((cid) => {
            const cb = blocks.get(cid);
            if (!cb) return "";
            return `<div class="notion-col">${renderBlockList(cb.content)}</div>`;
          })
          .join("");
        return `<div class="notion-columns">${cols}</div>`;
      }
      case "page": {
        const childId = block.id.replace(/-/g, "");
        const childUrl = `${usedOrigin}/${childId}`;
        linkedUrls.add(childUrl);
        return `<div class="child-page-link">📄 <a href="${escapeHtml(childUrl)}">${textHtml || "Subpage"}</a></div>`;
      }
      default:
        if (textHtml || childrenHtml) {
          return `<div class="block-generic">${textHtml}${childrenHtml}</div>`;
        }
        return "";
    }
  }

  const bodyHtml = renderBlockList(root.content);
  if (!bodyHtml.trim()) return null;

  return {
    pageId,
    title,
    bodyHtml,
    linkedUrls: Array.from(linkedUrls),
    method: "notion-api-v3",
  };
}

async function fetchNotionViaChromium(
  urlOrPageId: string,
  pageId: string
): Promise<ExtractedNotionPage> {
  const targetUrl = urlOrPageId.startsWith("http")
    ? urlOrPageId
    : `https://www.notion.so/${pageId}`;

  const browser = await getBrowser();
  const page = await browser.newPage();

  try {
    await page.setUserAgent(
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    );
    await page.setViewport({ width: 1280, height: 900 });

    await page.goto(targetUrl, {
      waitUntil: "networkidle2",
      timeout: 30_000,
    });

    // Wait for Notion main content to render
    await page
      .waitForSelector(".notion-page-content, [data-block-id]", { timeout: 15_000 })
      .catch(() => {});

    // Give lazy blocks/images a short moment
    await new Promise((r) => setTimeout(r, 1500));

    const extracted = await page.evaluate(() => {
      // Check if Notion showed a login/not-found gate
      const bodyText = document.body?.innerText || "";
      const isPrivateOrNotFound =
        /This content does not exist|Log in to Notion|You do not have access/i.test(bodyText) &&
        !document.querySelector(".notion-page-content");

      if (isPrivateOrNotFound) {
        return { error: "Notion page is private or does not exist. Please enable 'Share to web'." };
      }

      const titleEl =
        document.querySelector(".notion-page-block h1") ||
        document.querySelector("h1") ||
        document.querySelector("title");
      const title = (titleEl?.textContent || document.title || "Notion Page")
        .replace(/\s*\|\s*Notion$/, "")
        .trim();

      // Collect public Notion links before stripping
      const links = new Set<string>();
      document.querySelectorAll("a[href]").forEach((a) => {
        const href = (a as HTMLAnchorElement).href;
        if (href && href.includes("notion.") && /[a-f0-9]{32}/i.test(href)) {
          links.add(href.split("#")[0]);
        }
      });

      const contentRoot = document.querySelector(".notion-page-content");
      if (!contentRoot) {
        return { error: "Could not locate Notion page content. Make sure the page is shared publicly." };
      }

      // Clone and sanitize Notion's chrome/interactive overlays while keeping clean structure
      const clone = contentRoot.cloneNode(true) as HTMLElement;
      clone.querySelectorAll("script, style, button[aria-label='Copy'], .notion-topbar, .notion-cursor-listener").forEach((el) => el.remove());

      // Convert Notion headings/blocks to semantic tags where possible for splitByHeading & typography
      clone.querySelectorAll(".notion-header-block").forEach((el) => {
        const h1 = document.createElement("h1");
        h1.innerHTML = el.innerHTML;
        el.replaceWith(h1);
      });
      clone.querySelectorAll(".notion-sub_header-block").forEach((el) => {
        const h2 = document.createElement("h2");
        h2.innerHTML = el.innerHTML;
        el.replaceWith(h2);
      });
      clone.querySelectorAll(".notion-sub_sub_header-block").forEach((el) => {
        const h3 = document.createElement("h3");
        h3.innerHTML = el.innerHTML;
        el.replaceWith(h3);
      });

      // Make relative image URLs absolute
      clone.querySelectorAll("img").forEach((img) => {
        const src = img.getAttribute("src");
        if (src && src.startsWith("/")) {
          img.setAttribute("src", window.location.origin + src);
        }
      });

      return {
        title,
        bodyHtml: clone.innerHTML,
        linkedUrls: Array.from(links),
      };
    });

    if ("error" in extracted && extracted.error) {
      throw new Error(extracted.error);
    }

    return {
      pageId,
      title: extracted.title || `Notion Page ${pageId.slice(0, 8)}`,
      bodyHtml: extracted.bodyHtml || "",
      linkedUrls: extracted.linkedUrls || [],
      method: "chromium-fallback",
    };
  } finally {
    await page.close().catch(() => {});
  }
}

export async function extractNotionPage(
  pageIdOrUrl: string,
  fullUrl?: string
): Promise<ExtractedNotionPage> {
  const pageId = extractNotionPageId(fullUrl || pageIdOrUrl);
  if (!pageId) {
    throw new Error("Invalid Notion URL or Page ID (must contain a 32-character hex ID).");
  }

  let originHint: string | undefined;
  if (fullUrl) {
    try {
      originHint = new URL(fullUrl).origin;
    } catch {
      originHint = undefined;
    }
  }

  // Tier 1: Fast structured Notion API v3
  const apiResult = await fetchNotionApiV3(pageId, originHint);
  if (apiResult) {
    return apiResult;
  }

  // Tier 2: Headless Chromium DOM extraction fallback
  return fetchNotionViaChromium(fullUrl || `https://www.notion.so/${pageId}`, pageId);
}
