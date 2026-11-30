import fs from "fs";
import path from "path";
import { Marked } from "marked";
import hljs from "highlight.js";
import katex from "katex";
import {
  FONT_FAMILIES,
  GOOGLE_FONTS_URLS,
  PdfConfig,
  getThemePalette,
} from "./pdf-config";

let cachedKatexCss: string | null = null;

function getKatexCss(): string {
  if (cachedKatexCss !== null) return cachedKatexCss;
  try {
    const cssPath = path.join(process.cwd(), "node_modules", "katex", "dist", "katex.min.css");
    let css = fs.readFileSync(cssPath, "utf-8");
    // Point relative font URLs to CDN fallback if needed, or keep clean
    css = css.replace(
      /url\(fonts\//g,
      "url(https://cdn.jsdelivr.net/npm/katex@0.16.21/dist/fonts/"
    );
    cachedKatexCss = css;
  } catch {
    cachedKatexCss = "";
  }
  return cachedKatexCss;
}

const CODE_THEMES: Record<PdfConfig["codeStyle"], string> = {
  github: `
    .code-block, pre { background: #f6f8fa; color: #24292e; border: 1px solid #d0d7de; }
    .hljs-comment, .hljs-quote { color: #6a737d; font-style: italic; }
    .hljs-keyword, .hljs-selector-tag, .hljs-subst { color: #d73a49; font-weight: 600; }
    .hljs-number, .hljs-literal, .hljs-variable, .hljs-template-variable { color: #005cc5; }
    .hljs-string, .hljs-doctag { color: #032f62; }
    .hljs-title, .hljs-section, .hljs-selector-id { color: #6f42c1; font-weight: 600; }
    .hljs-type, .hljs-class .hljs-title { color: #22863a; }
    .hljs-built_in, .hljs-builtin-name { color: #e36209; }
    .hljs-attr, .hljs-attribute { color: #005cc5; }
  `,
  dracula: `
    .code-block, pre { background: #282a36; color: #f8f8f2; border: 1px solid #44475a; }
    .hljs-comment, .hljs-quote { color: #6272a4; font-style: italic; }
    .hljs-keyword, .hljs-selector-tag, .hljs-subst { color: #ff79c6; font-weight: 600; }
    .hljs-number, .hljs-literal { color: #bd93f9; }
    .hljs-string, .hljs-doctag { color: #f1fa8c; }
    .hljs-title, .hljs-section, .hljs-selector-id { color: #50fa7b; font-weight: 600; }
    .hljs-type, .hljs-class .hljs-title, .hljs-built_in { color: #8be9fd; }
    .hljs-variable, .hljs-attr, .hljs-attribute { color: #50fa7b; }
  `,
  solarized: `
    .code-block, pre { background: #002b36; color: #839496; border: 1px solid #073642; }
    .hljs-comment, .hljs-quote { color: #586e75; font-style: italic; }
    .hljs-keyword, .hljs-selector-tag { color: #859900; font-weight: 600; }
    .hljs-number, .hljs-literal { color: #2aa198; }
    .hljs-string, .hljs-doctag { color: #2aa198; }
    .hljs-title, .hljs-section { color: #268bd2; font-weight: 600; }
    .hljs-type, .hljs-built_in { color: #b58900; }
    .hljs-variable, .hljs-attr { color: #cb4b16; }
  `,
};

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function preprocessMarkdownMath(md: string): string {
  // Replace block math $$...$$ first (avoiding fenced code blocks)
  const codeBlocks: string[] = [];
  let safe = md.replace(/```[\s\S]*?```/g, (match) => {
    const idx = codeBlocks.push(match) - 1;
    return `@@CODEBLOCK_${idx}@@`;
  });

  safe = safe.replace(/\$\$([\s\S]+?)\$\$/g, (_m, tex: string) => {
    try {
      return `<div class="notion-block-equation">${katex.renderToString(tex.trim(), {
        displayMode: true,
        throwOnError: false,
      })}</div>`;
    } catch {
      return `<div class="notion-block-equation">${escapeHtml(tex)}</div>`;
    }
  });

  // Inline math $...$ (single line, non-empty, not starting/ending with space)
  safe = safe.replace(/(?<!\$)\$(?!\s)([^\$\n]+?)(?<!\s)\$(?!\$)/g, (_m, tex: string) => {
    try {
      return `<span class="notion-inline-equation">${katex.renderToString(tex.trim(), {
        displayMode: false,
        throwOnError: false,
      })}</span>`;
    } catch {
      return `<span>${escapeHtml(tex)}</span>`;
    }
  });

  // Restore code blocks
  safe = safe.replace(/@@CODEBLOCK_(\d+)@@/g, (_m, i) => codeBlocks[Number(i)]);
  return safe;
}

export function renderMarkdownToBodyHtml(markdown: string): string {
  const withMath = preprocessMarkdownMath(markdown);
  const marked = new Marked({
    gfm: true,
    breaks: false,
    renderer: {
      code({ text, lang }) {
        const language = (lang || "").trim().toLowerCase();
        let highlighted = escapeHtml(text);
        try {
          if (language && hljs.getLanguage(language)) {
            highlighted = hljs.highlight(text, { language }).value;
          } else if (text.trim()) {
            highlighted = hljs.highlightAuto(text).value;
          }
        } catch {
          // fallback
        }
        return `<pre class="code-block"><code class="hljs ${language ? `language-${escapeHtml(language)}` : ""}">${highlighted}</code></pre>`;
      },
    },
  });

  return marked.parse(withMath) as string;
}

export function renderPlainTextToBodyHtml(text: string): string {
  const paragraphs = text
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((block) => `<p>${escapeHtml(block).replace(/\n/g, "<br/>")}</p>`)
    .join("\n");
  return `<div class="plain-text-content">${paragraphs}</div>`;
}

export function buildPdfDocumentHtml(
  bodyHtml: string,
  config: PdfConfig,
  title = "PDF Render"
): string {
  const palette = getThemePalette(config.theme, config.themeVariant);
  const fontStack = FONT_FAMILIES[config.fontFamily];
  const fontLink = GOOGLE_FONTS_URLS[config.fontFamily];
  const katexCss = getKatexCss();
  const codeThemeCss = CODE_THEMES[config.codeStyle];

  const h1Size = (config.fontSize * 1.9 * config.headingScale).toFixed(2);
  const h2Size = (config.fontSize * 1.5 * config.headingScale).toFixed(2);
  const h3Size = (config.fontSize * 1.25 * config.headingScale).toFixed(2);

  const equationFontRule =
    config.equationFont === "document"
      ? `.katex, .katex * { font-family: ${fontStack} !important; }`
      : "";

  const splitRule = config.splitByHeading
    ? `
      .pdf-body h1:not(:first-child) {
        page-break-before: always;
        break-before: page;
      }
    `
    : "";

  const safeCustomCss = config.customCSS ? config.customCSS.replace(/<\/style/gi, "") : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(title)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link rel="stylesheet" href="${fontLink}" />
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fira+Code:wght@400;500&display=swap" />
  <style>
    ${katexCss}
  </style>
  <style>
    @page {
      size: ${config.pageSize.toUpperCase()} ${config.orientation};
      background: ${palette.background};
    }

    *, *::before, *::after {
      box-sizing: border-box;
    }

    html, body {
      margin: 0;
      padding: 0;
      background-color: ${palette.background};
      color: ${palette.text};
      font-family: ${fontStack};
      font-size: ${config.fontSize}px;
      line-height: ${config.lineHeight};
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }

    .pdf-body {
      width: 100%;
      overflow-wrap: break-word;
      word-wrap: break-word;
    }

    .pdf-body > :first-child {
      margin-top: 0;
    }

    .pdf-body > :last-child {
      margin-bottom: 0;
    }

    h1, h2, h3, h4, h5, h6 {
      color: ${palette.text};
      font-weight: 700;
      line-height: 1.25;
      page-break-after: avoid;
      break-after: avoid;
    }

    h1 { font-size: ${h1Size}px; margin: 1.4em 0 0.5em; }
    h2 { font-size: ${h2Size}px; margin: 1.25em 0 0.45em; }
    h3 { font-size: ${h3Size}px; margin: 1.1em 0 0.4em; }

    p {
      margin: 0.55em 0;
    }

    p.empty-line {
      margin: 0.35em 0;
      min-height: 0.75em;
    }

    a {
      color: ${palette.link};
      text-decoration: underline;
      text-underline-offset: 2px;
    }

    ul, ol {
      margin: 0.5em 0;
      padding-left: 1.6em;
    }

    li {
      margin: 0.25em 0;
    }

    blockquote {
      margin: 0.8em 0;
      padding: 0.4em 0 0.4em 1em;
      border-left: 3.5px solid ${palette.muted};
      color: ${palette.muted};
    }

    hr {
      border: none;
      border-top: 1px solid ${palette.border};
      margin: 1.2em 0;
    }

    code.inline-code, :not(pre) > code {
      font-family: "Fira Code", ui-monospace, SFMono-Regular, monospace;
      font-size: 0.88em;
      background-color: ${palette.surface};
      padding: 0.12em 0.35em;
      border-radius: 4px;
    }

    pre, .code-block {
      margin: 0.9em 0;
      padding: 0.9em 1.1em;
      border-radius: 6px;
      overflow-x: hidden;
      white-space: pre-wrap;
      word-break: break-word;
      font-family: "Fira Code", ui-monospace, SFMono-Regular, monospace;
      font-size: 0.86em;
      line-height: 1.5;
      page-break-inside: avoid;
      break-inside: avoid;
    }

    pre code {
      background: transparent !important;
      padding: 0 !important;
      font-family: inherit;
      font-size: inherit;
    }

    ${codeThemeCss}

    .callout {
      display: flex;
      gap: 0.75em;
      align-items: flex-start;
      background-color: ${palette.surface};
      border: 1px solid ${palette.border};
      border-radius: 6px;
      padding: 0.85em 1em;
      margin: 0.8em 0;
      page-break-inside: avoid;
    }

    .callout-icon {
      font-size: 1.2em;
      line-height: 1.3;
      flex-shrink: 0;
    }

    .callout-icon-img {
      width: 20px;
      height: 20px;
      object-fit: contain;
      flex-shrink: 0;
    }

    .callout-body {
      flex: 1;
      min-width: 0;
    }

    .callout-body > p:first-child {
      margin-top: 0;
    }

    .todo-item {
      display: flex;
      align-items: flex-start;
      gap: 0.55em;
      margin: 0.35em 0;
    }

    .todo-box {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 1.1em;
      height: 1.1em;
      margin-top: 0.2em;
      border: 1.5px solid ${palette.muted};
      border-radius: 3px;
      font-size: 0.8em;
      flex-shrink: 0;
    }

    .todo-box.checked {
      background: ${palette.link};
      border-color: ${palette.link};
      color: #ffffff;
    }

    .todo-done {
      text-decoration: line-through;
      color: ${palette.muted};
    }

    .toggle-block {
      margin: 0.6em 0;
    }

    .toggle-summary {
      font-weight: 600;
    }

    .toggle-content {
      margin-left: 1.25em;
      padding-left: 0.75em;
      border-left: 2px solid ${palette.border};
    }

    .indent {
      margin-left: 1.4em;
    }

    .table-wrap {
      margin: 0.9em 0;
      width: 100%;
    }

    table {
      width: 100%;
      border-collapse: collapse;
      font-size: ${(config.fontSize * config.tableScale).toFixed(2)}px;
      margin: 0.75em 0;
    }

    th, td {
      border: 1px solid ${palette.border};
      padding: 0.45em 0.65em;
      text-align: left;
      vertical-align: top;
    }

    th {
      background-color: ${palette.surface};
      font-weight: 600;
    }

    figure.notion-image {
      margin: 1em 0;
      text-align: center;
      page-break-inside: avoid;
    }

    img {
      max-width: 100%;
      height: auto;
      border-radius: 4px;
    }

    figcaption, .caption {
      font-size: 0.85em;
      color: ${palette.muted};
      margin-top: 0.35em;
      text-align: center;
    }

    .bookmark {
      border: 1px solid ${palette.border};
      border-radius: 6px;
      padding: 0.75em 1em;
      margin: 0.75em 0;
      background: ${palette.surface};
      page-break-inside: avoid;
    }

    .bookmark a {
      text-decoration: none;
      color: inherit;
      display: block;
    }

    .bookmark-title {
      font-weight: 600;
      margin-bottom: 0.2em;
    }

    .bookmark-desc {
      font-size: 0.88em;
      color: ${palette.muted};
      margin-bottom: 0.25em;
    }

    .bookmark-url {
      font-size: 0.8em;
      color: ${palette.link};
      word-break: break-all;
    }

    .notion-columns {
      display: flex;
      gap: 1.25em;
      margin: 0.75em 0;
    }

    .notion-col {
      flex: 1;
      min-width: 0;
    }

    .child-page-link {
      margin: 0.4em 0;
      font-weight: 500;
    }

    .notion-block-equation {
      margin: 1em 0;
      text-align: center;
      font-size: ${config.equationScale}em;
      page-break-inside: avoid;
    }

    .notion-inline-equation {
      font-size: ${config.equationScale}em;
    }

    ${equationFontRule}
    ${splitRule}
    ${safeCustomCss}
  </style>
</head>
<body>
  <article class="pdf-body">
    ${bodyHtml}
  </article>
</body>
</html>`;
}
