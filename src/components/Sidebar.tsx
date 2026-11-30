"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronDown, Minus, Plus, Bookmark, RotateCcw } from "lucide-react";
import { ZodError } from "zod";
import {
  DEFAULT_PDF_CONFIG,
  FONT_FAMILIES,
  FONT_LABELS,
  FontFamilyKey,
  PdfConfig,
  SavedPreset,
  THEME_VARIANTS,
  pdfConfigSchema,
} from "@/lib/pdf-config";
import { SidebarLogo } from "./SidebarLogo";

const PRESETS_KEY = "pdftion_local_presets_v1";

function roundVal(n: number, decimals = 1): number {
  const f = Math.pow(10, decimals);
  return Math.round(n * f) / f;
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h4 className="text-sm font-medium text-gray-700 mb-2">{children}</h4>;
}

interface NumericInputProps {
  value: string;
  onChange: (e: { target: { value: string; step?: string; min?: string; max?: string } }) => void;
  onBlur: (e: { target: { value: string; step?: string; min?: string; max?: string } }) => void;
  min: number;
  max: number;
  step?: number;
  label: string;
  error?: string;
  unit?: string;
  decimals?: number;
}

function NumericInput({
  value,
  onChange,
  onBlur,
  min,
  max,
  step = 1,
  label,
  error,
  unit = "",
  decimals = 0,
}: NumericInputProps) {
  return (
    <div>
      <label className="block text-sm text-gray-700 mb-1">{label}</label>
      <div className="flex rounded-lg shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] overflow-hidden">
        <button
          type="button"
          onClick={() => {
            const cur = parseFloat(value) || min;
            onChange({
              target: {
                value: roundVal(Math.max(min, cur - step), decimals).toString(),
                step: String(step),
              },
            });
          }}
          className="relative inline-flex items-center border-2 border-r-0 border-black bg-white px-2 py-2 text-gray-900 hover:bg-gray-50 rounded-l-lg"
          aria-label={`Decrease ${label}`}
        >
          <Minus className="h-4 w-4" />
        </button>
        <div className="relative flex flex-grow items-stretch">
          <input
            type="number"
            value={value}
            onChange={(e) => onChange(e)}
            onBlur={(e) => onBlur(e)}
            min={min}
            max={max}
            step={step}
            className="block w-full border-y-2 border-black py-1.5 text-center text-gray-900 focus:outline-none sm:text-sm bg-white hover:bg-gray-50"
          />
          {unit && (
            <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-1.5">
              <span className="text-gray-500 text-xs">{unit}</span>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={() => {
            const cur = parseFloat(value) || min;
            onChange({
              target: {
                value: roundVal(Math.min(max, cur + step), decimals).toString(),
                step: String(step),
              },
            });
          }}
          className="relative inline-flex items-center border-2 border-l-0 border-black bg-white px-2 py-2 text-gray-900 hover:bg-gray-50 rounded-r-lg"
          aria-label={`Increase ${label}`}
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
}

function ThemeSelector({
  theme,
  variant,
  onChange,
}: {
  theme: "light" | "dark";
  variant: string;
  onChange: (theme: "light" | "dark", variant: PdfConfig["themeVariant"]) => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("click", onDocClick);
    return () => document.removeEventListener("click", onDocClick);
  }, []);

  const variants = THEME_VARIANTS[theme] as Record<
    string,
    { name: string; background: string; text: string }
  >;
  const activeKey = variant in variants ? variant : "default";
  const activePalette = variants[activeKey];

  return (
    <div className="space-y-4" ref={wrapRef}>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => onChange("light", "default")}
          className={`flex-1 p-2 border-2 rounded-lg transition-colors text-sm font-medium ${
            theme === "light"
              ? "border-black bg-white shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]"
              : "border-gray-200 text-gray-500 hover:border-gray-300"
          }`}
        >
          Light
        </button>
        <button
          type="button"
          onClick={() => onChange("dark", "default")}
          className={`flex-1 p-2 border-2 rounded-lg transition-colors text-sm font-medium ${
            theme === "dark"
              ? "border-black bg-white shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]"
              : "border-gray-200 text-gray-500 hover:border-gray-300"
          }`}
        >
          Dark
        </button>
      </div>

      <div className="relative">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="w-full p-3 border-2 border-black rounded-lg shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] bg-white text-left group"
        >
          <div className="flex items-center gap-3">
            <div
              className="w-6 h-6 rounded border border-black/15 flex items-center justify-center shrink-0"
              style={{ backgroundColor: activePalette.background }}
            >
              <span style={{ color: activePalette.text, fontSize: "10px", fontWeight: 600 }}>
                Aa
              </span>
            </div>
            <div className="flex-1 font-medium text-sm">{activePalette.name}</div>
            <ChevronDown className="w-4 h-4 text-gray-500 group-hover:text-gray-700" />
          </div>
        </button>

        {open && (
          <div className="absolute z-30 w-full mt-2 bg-white border-2 border-black rounded-lg shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] p-2">
            {Object.entries(variants).map(([k, p]) => (
              <button
                type="button"
                key={k}
                onClick={() => {
                  onChange(theme, k as PdfConfig["themeVariant"]);
                  setOpen(false);
                }}
                className={`w-full p-2 rounded flex items-center gap-3 hover:bg-gray-50 ${
                  k === activeKey ? "bg-gray-100" : ""
                }`}
              >
                <div
                  className="w-6 h-6 rounded border border-black/15 flex items-center justify-center shrink-0"
                  style={{ backgroundColor: p.background }}
                >
                  <span style={{ color: p.text, fontSize: "10px", fontWeight: 600 }}>Aa</span>
                </div>
                <div className="flex-1 text-left font-medium text-sm">{p.name}</div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function FontSelector({
  value,
  onChange,
}: {
  value: FontFamilyKey;
  onChange: (v: FontFamilyKey) => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("click", onDocClick);
    return () => document.removeEventListener("click", onDocClick);
  }, []);

  return (
    <div className="relative" ref={wrapRef}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full px-3 py-2 text-left border-2 border-black rounded-lg shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] bg-white hover:bg-gray-50 focus:outline-none group"
      >
        <div className="flex items-center justify-between">
          <div className="flex-1 min-w-0">
            <div className="font-medium text-sm" style={{ fontFamily: FONT_FAMILIES[value] }}>
              {FONT_LABELS[value]}
            </div>
            <div
              className="text-xs text-gray-500 truncate"
              style={{ fontFamily: FONT_FAMILIES[value] }}
            >
              The quick brown fox jumps over the lazy dog
            </div>
          </div>
          <ChevronDown className="w-4 h-4 ml-2 shrink-0 text-gray-500" />
        </div>
      </button>

      {open && (
        <div className="absolute z-50 w-full mt-1 bg-white border-2 border-black rounded-lg shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] max-h-[280px] overflow-y-auto">
          {(Object.keys(FONT_FAMILIES) as FontFamilyKey[]).map((key) => (
            <button
              type="button"
              key={key}
              onClick={() => {
                onChange(key);
                setOpen(false);
              }}
              className={`w-full px-3 py-2 text-left hover:bg-gray-50 ${
                key === value ? "bg-blue-50" : ""
              }`}
            >
              <div className="font-medium text-sm" style={{ fontFamily: FONT_FAMILIES[key] }}>
                {FONT_LABELS[key]}
              </div>
              <div
                className="text-xs text-gray-500 truncate"
                style={{ fontFamily: FONT_FAMILIES[key] }}
              >
                The quick brown fox jumps over the lazy dog
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

interface SidebarProps {
  config: PdfConfig;
  onConfigChange?: (next: PdfConfig) => void;
  showLogo?: boolean;
}

export function Sidebar({ config, onConfigChange, showLogo = false }: SidebarProps) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [draft, setDraft] = useState<PdfConfig>(config);
  const [rawInputs, setRawInputs] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<{
    margins: Partial<Record<keyof PdfConfig["margins"], string>>;
    [key: string]: unknown;
  }>({ margins: {} });
  const [dirty, setDirty] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [presets, setPresets] = useState<SavedPreset[]>([]);
  const [presetSavedMsg, setPresetSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    setDraft(config);
    setRawInputs({});
    setDirty(false);
    setErrors({ margins: {} });
  }, [config]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(PRESETS_KEY);
      if (saved) setPresets(JSON.parse(saved) as SavedPreset[]);
    } catch {
      // ignore
    }
  }, []);

  const updateDraft = useCallback((patch: Partial<PdfConfig>) => {
    setDirty(true);
    setDraft((prev) => {
      const next = { ...prev, ...patch };
      try {
        pdfConfigSchema.parse(next);
        setErrors({ margins: {} });
      } catch (err) {
        if (err instanceof ZodError) {
          const nextErr: { margins: Record<string, string>; [k: string]: unknown } = {
            margins: {},
          };
          for (const issue of err.issues) {
            if (issue.path.length === 1) {
              nextErr[String(issue.path[0])] = issue.message;
            } else if (issue.path.length === 2 && issue.path[0] === "margins") {
              nextErr.margins[String(issue.path[1])] = issue.message;
            }
          }
          setErrors(nextErr);
        }
      }
      return next;
    });
  }, []);

  const applyChanges = useCallback(() => {
    try {
      const validated = pdfConfigSchema.parse(draft);
      if (onConfigChange) {
        onConfigChange(validated);
      } else {
        const sp = new URLSearchParams(searchParams.toString());
        sp.set("config", JSON.stringify(validated));
        router.replace(`?${sp.toString()}`);
      }
      setDirty(false);
      setErrors({ margins: {} });
      setMobileOpen(false);
    } catch {
      // validation errors already shown
    }
  }, [draft, onConfigChange, router, searchParams]);

  const handleSavePreset = () => {
    const name = window.prompt("Enter a name for this PDF preset:");
    if (!name?.trim()) return;
    const item: SavedPreset = {
      id: crypto.randomUUID(),
      name: name.trim().slice(0, 60),
      createdAt: new Date().toISOString(),
      config: draft,
    };
    const next = [item, ...presets];
    setPresets(next);
    try {
      localStorage.setItem(PRESETS_KEY, JSON.stringify(next));
      setPresetSavedMsg(`Saved "${item.name}"`);
      setTimeout(() => setPresetSavedMsg(null), 2500);
    } catch {
      // ignore
    }
  };

  const handleResetDefaults = () => {
    setDraft(DEFAULT_PDF_CONFIG);
    setRawInputs({});
    setDirty(true);
    setErrors({ margins: {} });
  };

  type FieldTarget = keyof PdfConfig | { margins: keyof PdfConfig["margins"] };

  const handleNumChange = (
    e: { target: { value: string; step?: string } },
    field: FieldTarget
  ) => {
    const val = e.target.value;
    const key = typeof field === "object" ? `margins.${field.margins}` : String(field);
    setRawInputs((prev) => ({ ...prev, [key]: val }));
    if (val === "") return;
    const stepStr = e.target.step || "1";
    const decimals = stepStr.includes(".") ? stepStr.split(".")[1].length : 0;
    const parsed = parseFloat(val);
    if (isNaN(parsed)) return;
    const rounded = roundVal(parsed, decimals);
    if (typeof field === "object") {
      updateDraft({ margins: { ...draft.margins, [field.margins]: rounded } });
    } else {
      updateDraft({ [field]: rounded } as Partial<PdfConfig>);
    }
  };

  const handleNumBlur = (
    e: { target: { value: string; step?: string; min?: string; max?: string } },
    field: FieldTarget
  ) => {
    const key = typeof field === "object" ? `margins.${field.margins}` : String(field);
    const val = e.target.value;
    if (val === "") {
      const cur = typeof field === "object" ? draft.margins[field.margins] : draft[field];
      setRawInputs((prev) => ({ ...prev, [key]: String(cur) }));
      return;
    }
    const min = parseFloat(e.target.min || "-Infinity");
    const max = parseFloat(e.target.max || "Infinity");
    const stepStr = e.target.step || "1";
    const decimals = stepStr.includes(".") ? stepStr.split(".")[1].length : 0;
    const clamped = roundVal(Math.max(min, Math.min(max, parseFloat(val) || min)), decimals);
    setRawInputs((prev) => ({ ...prev, [key]: String(clamped) }));
    if (typeof field === "object") {
      updateDraft({ margins: { ...draft.margins, [field.margins]: clamped } });
    } else {
      updateDraft({ [field]: clamped } as Partial<PdfConfig>);
    }
  };

  const getFieldValue = (field: FieldTarget): string => {
    const key = typeof field === "object" ? `margins.${field.margins}` : String(field);
    if (key in rawInputs) return rawInputs[key];
    return typeof field === "object"
      ? String(draft.margins[field.margins])
      : String(draft[field]);
  };

  const hasErrors =
    Object.keys(errors).filter((k) => k !== "margins").length > 0 ||
    Object.keys(errors.margins).length > 0;

  const sectionsContent = (
    <div className="space-y-8">
      {/* Presets bar */}
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold text-gray-900">Presets</h3>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleSavePreset}
              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium border-2 border-black rounded bg-yellow-50 hover:bg-yellow-100"
              title="Save current settings as preset"
            >
              <Bookmark className="w-3.5 h-3.5" /> Save
            </button>
            <button
              type="button"
              onClick={handleResetDefaults}
              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium border-2 border-black rounded bg-white hover:bg-gray-50"
              title="Reset to defaults"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
        {presetSavedMsg && (
          <p className="text-xs text-green-700 font-medium">{presetSavedMsg}</p>
        )}
        {presets.length > 0 && (
          <select
            defaultValue=""
            onChange={(e) => {
              const found = presets.find((p) => p.id === e.target.value);
              if (found) {
                setDraft(found.config);
                setRawInputs({});
                setDirty(true);
              }
            }}
            className="block w-full px-3 py-1.5 text-sm border-2 border-black rounded-lg bg-white"
          >
            <option value="" disabled>
              Load saved preset...
            </option>
            {presets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        )}
      </section>

      {/* Theme */}
      <section>
        <h3 className="text-base font-semibold text-gray-900 mb-4">Theme</h3>
        <ThemeSelector
          theme={draft.theme}
          variant={draft.themeVariant}
          onChange={(t, v) => updateDraft({ theme: t, themeVariant: v })}
        />
      </section>

      {/* Typography */}
      <section>
        <h3 className="text-base font-semibold text-gray-900 mb-4">Typography</h3>
        <div className="space-y-4">
          <NumericInput
            label="Font Size"
            value={getFieldValue("fontSize")}
            onChange={(e) => handleNumChange(e, "fontSize")}
            onBlur={(e) => handleNumBlur(e, "fontSize")}
            min={8}
            max={72}
            step={1}
            unit="px"
            error={typeof errors.fontSize === "string" ? errors.fontSize : undefined}
          />
          <NumericInput
            label="Line Height"
            value={getFieldValue("lineHeight")}
            onChange={(e) => handleNumChange(e, "lineHeight")}
            onBlur={(e) => handleNumBlur(e, "lineHeight")}
            min={1}
            max={3}
            step={0.1}
            decimals={1}
            error={typeof errors.lineHeight === "string" ? errors.lineHeight : undefined}
          />
          <div>
            <label className="block text-sm text-gray-700 mb-1">Font Family</label>
            <FontSelector
              value={draft.fontFamily}
              onChange={(fontFamily) => updateDraft({ fontFamily })}
            />
          </div>
          <NumericInput
            label="Heading Scale"
            value={getFieldValue("headingScale")}
            onChange={(e) => handleNumChange(e, "headingScale")}
            onBlur={(e) => handleNumBlur(e, "headingScale")}
            min={1}
            max={2}
            step={0.05}
            decimals={2}
            error={typeof errors.headingScale === "string" ? errors.headingScale : undefined}
          />
          <NumericInput
            label="Table Scale"
            value={getFieldValue("tableScale")}
            onChange={(e) => handleNumChange(e, "tableScale")}
            onBlur={(e) => handleNumBlur(e, "tableScale")}
            min={0.5}
            max={1}
            step={0.05}
            decimals={2}
            error={typeof errors.tableScale === "string" ? errors.tableScale : undefined}
          />
        </div>
      </section>

      {/* Margins */}
      <section>
        <h3 className="text-base font-semibold text-gray-900 mb-4">Margins</h3>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <NumericInput
              label="Top"
              value={getFieldValue({ margins: "top" })}
              onChange={(e) => handleNumChange(e, { margins: "top" })}
              onBlur={(e) => handleNumBlur(e, { margins: "top" })}
              min={0}
              max={100}
              step={4}
              unit="px"
              error={errors.margins.top}
            />
            <NumericInput
              label="Bottom"
              value={getFieldValue({ margins: "bottom" })}
              onChange={(e) => handleNumChange(e, { margins: "bottom" })}
              onBlur={(e) => handleNumBlur(e, { margins: "bottom" })}
              min={0}
              max={100}
              step={4}
              unit="px"
              error={errors.margins.bottom}
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <NumericInput
              label="Left"
              value={getFieldValue({ margins: "left" })}
              onChange={(e) => handleNumChange(e, { margins: "left" })}
              onBlur={(e) => handleNumBlur(e, { margins: "left" })}
              min={0}
              max={100}
              step={4}
              unit="px"
              error={errors.margins.left}
            />
            <NumericInput
              label="Right"
              value={getFieldValue({ margins: "right" })}
              onChange={(e) => handleNumChange(e, { margins: "right" })}
              onBlur={(e) => handleNumBlur(e, { margins: "right" })}
              min={0}
              max={100}
              step={4}
              unit="px"
              error={errors.margins.right}
            />
          </div>
        </div>
      </section>

      {/* Page Settings */}
      <section>
        <h3 className="text-base font-semibold text-gray-900 mb-4">Page Settings</h3>
        <div className="space-y-4">
          <div>
            <label className="block text-sm text-gray-700 mb-1">Page Size</label>
            <select
              value={draft.pageSize}
              onChange={(e) =>
                updateDraft({ pageSize: e.target.value as PdfConfig["pageSize"] })
              }
              className="block w-full px-3 py-2 border-2 border-black rounded-lg shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] bg-white hover:bg-gray-50 focus:outline-none text-sm"
            >
              <option value="a4">A4</option>
              <option value="letter">Letter</option>
              <option value="legal">Legal</option>
              <option value="tabloid">Tabloid</option>
            </select>
          </div>
          <div>
            <label className="block text-sm text-gray-700 mb-1">Orientation</label>
            <div className="grid grid-cols-2 gap-3">
              {(["portrait", "landscape"] as const).map((ori) => (
                <button
                  type="button"
                  key={ori}
                  onClick={() => updateDraft({ orientation: ori })}
                  className={`px-3 py-2 border-2 rounded-lg text-sm font-medium transition-all ${
                    draft.orientation === ori
                      ? "border-black bg-white shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]"
                      : "border-gray-200 text-gray-500 hover:border-gray-300"
                  }`}
                >
                  {ori.charAt(0).toUpperCase() + ori.slice(1)}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={draft.splitByHeading}
                onChange={(e) => updateDraft({ splitByHeading: e.target.checked })}
                className="h-4 w-4 text-blue-600 border-2 border-gray-300 rounded"
              />
              <span className="ml-2 text-sm text-gray-700">Split pages by Heading 1</span>
            </label>
            <p className="text-xs text-gray-500 mt-1">
              Automatically add page breaks before each H1 heading
            </p>
          </div>
        </div>
      </section>

      {/* Content Styling */}
      <section>
        <h3 className="text-base font-semibold text-gray-900 mb-4">Content Styling</h3>
        <div className="space-y-4">
          <div>
            <label className="block text-sm text-gray-700 mb-1">Code Style</label>
            <select
              value={draft.codeStyle}
              onChange={(e) =>
                updateDraft({ codeStyle: e.target.value as PdfConfig["codeStyle"] })
              }
              className="block w-full px-3 py-2 border-2 border-black rounded-lg shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] bg-white hover:bg-gray-50 focus:outline-none text-sm"
            >
              <option value="github">GitHub</option>
              <option value="dracula">Dracula</option>
              <option value="solarized">Solarized</option>
            </select>
          </div>
          <div className="space-y-3 pt-2">
            <SectionTitle>Equations</SectionTitle>
            <div>
              <label className="block text-sm text-gray-700 mb-1">Equation Font</label>
              <select
                value={draft.equationFont}
                onChange={(e) =>
                  updateDraft({ equationFont: e.target.value as PdfConfig["equationFont"] })
                }
                className="block w-full px-3 py-2 border-2 border-black rounded-lg shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] bg-white hover:bg-gray-50 focus:outline-none text-sm"
              >
                <option value="document">Same as document</option>
                <option value="latex">LaTeX default</option>
              </select>
            </div>
            <NumericInput
              label="Equation Scale"
              value={getFieldValue("equationScale")}
              onChange={(e) => handleNumChange(e, "equationScale")}
              onBlur={(e) => handleNumBlur(e, "equationScale")}
              min={0.5}
              max={2}
              step={0.1}
              decimals={1}
              error={typeof errors.equationScale === "string" ? errors.equationScale : undefined}
            />
          </div>
        </div>
      </section>

      {/* Advanced: Custom CSS & Watermark */}
      <section>
        <h3 className="text-base font-semibold text-gray-900 mb-3">Advanced</h3>
        <div className="space-y-4">
          <div>
            <label className="block text-sm text-gray-700 mb-1">Custom CSS</label>
            <textarea
              rows={4}
              value={draft.customCSS || ""}
              onChange={(e) => updateDraft({ customCSS: e.target.value || undefined })}
              placeholder="h1 { color: #1d4ed8; }"
              className="w-full p-2.5 text-xs font-mono border-2 border-black rounded-lg bg-white shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] focus:outline-none"
            />
          </div>
          <label className="flex items-center cursor-pointer">
            <input
              type="checkbox"
              checked={draft.showWatermark}
              onChange={(e) => updateDraft({ showWatermark: e.target.checked })}
              className="h-4 w-4 text-blue-600 border-2 border-gray-300 rounded"
            />
            <span className="ml-2 text-sm text-gray-700">Show footer watermark (optional)</span>
          </label>
        </div>
      </section>
    </div>
  );

  return (
    <>
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex w-80 shrink-0 border-r-2 border-black bg-white flex-col h-screen">
        {showLogo && <SidebarLogo subtitle="PDF Rendering" />}
        <div className="flex-1 overflow-y-auto px-6 py-4">{sectionsContent}</div>
        <div className="flex-none p-5 border-t border-gray-200 bg-white">
          {hasErrors && (
            <div className="p-3 mb-3 rounded-md bg-red-50 text-xs text-red-700">
              Please fix the highlighted fields before applying changes.
            </div>
          )}
          {dirty && !hasErrors && (
            <div className="p-3 mb-3 rounded-md bg-yellow-50 border border-yellow-200 text-xs text-yellow-800">
              You have unsaved changes. Click &quot;Apply Changes&quot; to update the preview.
            </div>
          )}
          <button
            type="button"
            onClick={applyChanges}
            disabled={!dirty || hasErrors}
            className="w-full px-4 py-2.5 text-sm font-bold font-mono uppercase text-white bg-blue-600 border-2 border-black rounded-md shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
          >
            Apply Changes
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      <div className="md:hidden fixed inset-x-0 bottom-0 z-50 pointer-events-none">
        <div
          className={`transform transition-transform duration-300 ease-in-out ${
            mobileOpen ? "translate-y-0" : "translate-y-[calc(100%-3.5rem)]"
          }`}
        >
          <div
            onClick={() => setMobileOpen((o) => !o)}
            className="h-14 bg-white border-t-2 border-x-2 border-black rounded-t-xl shadow-lg flex flex-col items-center justify-center cursor-pointer pointer-events-auto"
          >
            <div className="w-12 h-1 bg-gray-300 rounded-full mb-1.5" />
            <span className="text-sm text-gray-700 font-semibold font-mono">
              {mobileOpen ? "Close PDF Settings" : "Click to open PDF settings"}
            </span>
          </div>
          <div className="bg-white border-t border-gray-200 pointer-events-auto">
            <div className="flex items-center justify-between px-5 h-14 border-b border-gray-200 bg-gray-50">
              <button
                type="button"
                onClick={applyChanges}
                disabled={!dirty || hasErrors}
                className="px-3 py-1.5 text-xs font-bold uppercase text-white bg-blue-600 border-2 border-black rounded disabled:opacity-50"
              >
                Apply Changes
              </button>
              <span className="text-sm font-semibold font-mono">PDF Settings</span>
            </div>
            <div className="max-h-[65vh] overflow-y-auto px-5 py-4">{sectionsContent}</div>
          </div>
        </div>
      </div>
    </>
  );
}
