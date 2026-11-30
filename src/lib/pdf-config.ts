import { z } from "zod";

export const FONT_FAMILIES = {
  inter: '"Inter", sans-serif',
  roboto: '"Roboto", sans-serif',
  merriweather: '"Merriweather", serif',
  lato: '"Lato", sans-serif',
  playfair: '"Playfair Display", serif',
  source: '"Source Sans 3", sans-serif',
  nunito: '"Nunito", sans-serif',
  montserrat: '"Montserrat", sans-serif',
  fira: '"Fira Code", monospace',
} as const;

export type FontFamilyKey = keyof typeof FONT_FAMILIES;

export const FONT_LABELS: Record<FontFamilyKey, string> = {
  inter: "Inter",
  roboto: "Roboto",
  merriweather: "Merriweather",
  lato: "Lato",
  playfair: "Playfair Display",
  source: "Source Sans Pro",
  nunito: "Nunito",
  montserrat: "Montserrat",
  fira: "Fira Code",
};

export const GOOGLE_FONTS_URLS: Record<FontFamilyKey, string> = {
  inter: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap",
  roboto: "https://fonts.googleapis.com/css2?family=Roboto:ital,wght@0,400;0,500;0,700;1,400&display=swap",
  merriweather: "https://fonts.googleapis.com/css2?family=Merriweather:ital,wght@0,400;0,700;1,400&display=swap",
  lato: "https://fonts.googleapis.com/css2?family=Lato:ital,wght@0,400;0,700;1,400&display=swap",
  playfair: "https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,400;0,600;0,700;1,400&display=swap",
  source: "https://fonts.googleapis.com/css2?family=Source+Sans+3:ital,wght@0,400;0,600;0,700;1,400&display=swap",
  nunito: "https://fonts.googleapis.com/css2?family=Nunito:ital,wght@0,400;0,600;0,700;1,400&display=swap",
  montserrat: "https://fonts.googleapis.com/css2?family=Montserrat:ital,wght@0,400;0,600;0,700;1,400&display=swap",
  fira: "https://fonts.googleapis.com/css2?family=Fira+Code:wght@400;500;600;700&display=swap",
};

export interface ThemePalette {
  name: string;
  background: string;
  text: string;
  muted: string;
  link: string;
  surface: string;
  border: string;
}

export const THEME_VARIANTS: {
  light: Record<"default" | "paper" | "gray" | "mint" | "sky", ThemePalette>;
  dark: Record<"default" | "solarized" | "nord" | "deep" | "forest", ThemePalette>;
} = {
  light: {
    default: {
      name: "Pure White",
      background: "#ffffff",
      text: "#000000",
      muted: "#666666",
      link: "#0066cc",
      surface: "#f6f8fa",
      border: "#e5e7eb",
    },
    paper: {
      name: "Warm Paper",
      background: "#fdf6e3",
      text: "#073642",
      muted: "#586e75",
      link: "#2aa198",
      surface: "#eee8d5",
      border: "#d8d1be",
    },
    gray: {
      name: "Light Gray",
      background: "#f8f9fa",
      text: "#212529",
      muted: "#6c757d",
      link: "#0d6efd",
      surface: "#e9ecef",
      border: "#dee2e6",
    },
    mint: {
      name: "Soft Mint",
      background: "#f1f8f6",
      text: "#1a332e",
      muted: "#4d6962",
      link: "#2d8a78",
      surface: "#e3f1ec",
      border: "#c7e2d9",
    },
    sky: {
      name: "Cool Sky",
      background: "#f0f4f8",
      text: "#1c2833",
      muted: "#4a5568",
      link: "#3182ce",
      surface: "#e2ebf4",
      border: "#cbd5e1",
    },
  },
  dark: {
    default: {
      name: "Dark Gray",
      background: "#1a1a1a",
      text: "#ffffff",
      muted: "#999999",
      link: "#66b3ff",
      surface: "#262626",
      border: "#3a3a3a",
    },
    solarized: {
      name: "Solarized Dark",
      background: "#002b36",
      text: "#fdf6e3",
      muted: "#93a1a1",
      link: "#2aa198",
      surface: "#073642",
      border: "#154957",
    },
    nord: {
      name: "Nord Dark",
      background: "#2e3440",
      text: "#eceff4",
      muted: "#9199a6",
      link: "#88c0d0",
      surface: "#3b4252",
      border: "#4c566a",
    },
    deep: {
      name: "Deep Space",
      background: "#1b1f2f",
      text: "#f8f9fa",
      muted: "#a6b0cf",
      link: "#7f9cf5",
      surface: "#242a40",
      border: "#363e5c",
    },
    forest: {
      name: "Dark Forest",
      background: "#1d2521",
      text: "#f1f8f6",
      muted: "#9ab5ac",
      link: "#76b894",
      surface: "#27332d",
      border: "#384a41",
    },
  },
};

export const pdfConfigSchema = z.object({
  theme: z.enum(["light", "dark"]).default("light"),
  themeVariant: z
    .enum([
      "default",
      "paper",
      "gray",
      "mint",
      "sky",
      "solarized",
      "nord",
      "deep",
      "forest",
    ])
    .default("default"),
  fontSize: z.number().min(8).max(72).default(12),
  lineHeight: z.number().min(1).max(3).default(1.5),
  fontFamily: z
    .enum([
      "inter",
      "roboto",
      "merriweather",
      "lato",
      "playfair",
      "source",
      "nunito",
      "montserrat",
      "fira",
    ])
    .default("inter"),
  margins: z
    .object({
      top: z.number().min(0).max(100).default(60),
      right: z.number().min(0).max(100).default(80),
      bottom: z.number().min(0).max(100).default(60),
      left: z.number().min(0).max(100).default(80),
    })
    .default({ top: 60, right: 80, bottom: 60, left: 80 }),
  pageSize: z.enum(["a4", "letter", "legal", "tabloid"]).default("a4"),
  orientation: z.enum(["portrait", "landscape"]).default("portrait"),
  headingScale: z.number().min(1).max(2).default(1.2),
  codeStyle: z.enum(["github", "dracula", "solarized"]).default("github"),
  tableScale: z.number().min(0.5).max(1).default(0.85),
  equationFont: z.enum(["document", "latex"]).default("latex"),
  equationScale: z.number().min(0.5).max(2).default(1),
  splitByHeading: z.boolean().default(false),
  customCSS: z.string().optional(),
  showWatermark: z.boolean().default(false),
});

export type PdfConfig = z.infer<typeof pdfConfigSchema>;

export const DEFAULT_PDF_CONFIG: PdfConfig = pdfConfigSchema.parse({});

export function parsePdfConfig(input: unknown): PdfConfig {
  if (!input) return DEFAULT_PDF_CONFIG;
  let obj: unknown = input;
  if (typeof input === "string") {
    try {
      obj = JSON.parse(input);
    } catch {
      return DEFAULT_PDF_CONFIG;
    }
  }
  const res = pdfConfigSchema.safeParse(obj);
  if (res.success) return res.data;
  // Partial merge fallback so malformed fields don't break valid ones
  const raw = typeof obj === "object" && obj !== null ? (obj as Record<string, unknown>) : {};
  const merged = { ...DEFAULT_PDF_CONFIG, ...raw };
  const retry = pdfConfigSchema.safeParse(merged);
  return retry.success ? retry.data : DEFAULT_PDF_CONFIG;
}

export function getThemePalette(theme: "light" | "dark", variant: string): ThemePalette {
  if (theme === "light") {
    const lightMap = THEME_VARIANTS.light as Record<string, ThemePalette>;
    return lightMap[variant] || THEME_VARIANTS.light.default;
  }
  const darkMap = THEME_VARIANTS.dark as Record<string, ThemePalette>;
  return darkMap[variant] || THEME_VARIANTS.dark.default;
}

export interface SavedPreset {
  id: string;
  name: string;
  createdAt: string;
  config: PdfConfig;
}
