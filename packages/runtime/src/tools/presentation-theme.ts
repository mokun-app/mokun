import { relativeLuminance as wcagLuminance } from "../design/design-system-contrast.js";
import { normalizeHexColor } from "./document-writer.js";
import type {
  HexColor,
  PresentationSpec,
  PresentationTheme,
  PresentationThemePreset
} from "./presentation-generator-types.js";

/**
 * Three curated deck designs. Each preset is a palette + type pairing plus a
 * `style` that the layouts read as tokens (card vs. glass vs. hairline rule
 * surfaces, cover ornament, backdrop). Every derived color is pre-blended —
 * no shape transparency — so PowerPoint, Keynote, Google Slides and the
 * Quick Look preview all show the same slide.
 */
export type PresentationDesignStyle = "studio" | "midnight" | "editorial";

interface PresetDefinition extends Required<PresentationTheme> {
  style: PresentationDesignStyle;
  /** Bold headings (sans presets) vs. regular-weight display serif. */
  headingBold: boolean;
  /** Chart series colors after the accent (the accent always leads). */
  chartColors: HexColor[];
}

export const PRESENTATION_THEME_PRESETS: Record<PresentationThemePreset, PresetDefinition> = {
  // Light Swiss studio — warm off-white, ink type, one electric cobalt accent,
  // white cards with hairline borders. The safe default for anything.
  studio: {
    style: "studio",
    background: "F6F5F1",
    accent: "2B59FF",
    accentSecondary: "FF6A3D",
    textColor: "121316",
    mutedColor: "6A6B72",
    headingFont: "Aptos",
    bodyFont: "Aptos",
    headingBold: true,
    chartColors: ["FF6A3D", "121316", "9DB1FF", "C9C5BB"]
  },
  // Dark cinematic keynote — near-black canvas, aurora glow backdrop,
  // violet/aqua signal colors, glass surfaces.
  midnight: {
    style: "midnight",
    background: "0B0B12",
    accent: "8F7CFF",
    accentSecondary: "3EE6D1",
    textColor: "F4F4F8",
    mutedColor: "A3A3B8",
    headingFont: "Aptos",
    bodyFont: "Aptos",
    headingBold: true,
    chartColors: ["3EE6D1", "FF7AB6", "F4F4F8", "5D5D78"]
  },
  // Warm editorial — cream paper, display serif headlines, vermilion accent,
  // hairline rules instead of boxes. Reports, strategy, storytelling.
  editorial: {
    style: "editorial",
    background: "F3EDE3",
    accent: "B3401F",
    accentSecondary: "2F4A3A",
    textColor: "1C1A17",
    mutedColor: "6F675C",
    headingFont: "Georgia",
    bodyFont: "Aptos",
    headingBold: false,
    chartColors: ["2F4A3A", "D9A441", "1C1A17", "A89F91"]
  }
};

/**
 * Retired preset names stay accepted (stored sidecars and habits of local
 * models) and resolve to the closest of the three designs.
 */
const LEGACY_PRESET_ALIASES: Record<string, PresentationThemePreset> = {
  modern: "studio",
  minimal: "studio",
  vibrant: "studio",
  forest: "studio",
  prism: "studio",
  aurora: "midnight",
  graphite: "midnight",
  luxe: "midnight",
  dark: "midnight",
  atelier: "editorial",
  light: "studio"
};

const DEFAULT_PRESET: PresentationThemePreset = "studio";

export type ResolvedPresentationTheme = Required<PresentationTheme> & {
  preset: PresentationThemePreset;
  style: PresentationDesignStyle;
  headingBold: boolean;
  /** True when the (possibly overridden) background is dark. */
  dark: boolean;
  /** Card / panel fill, pre-blended against the background. */
  surface: HexColor;
  /** Hairline color for card borders, table rules and dividers. */
  hairline: HexColor;
  /** Stronger rule (table header underline, editorial masthead). */
  rule: HexColor;
  /** Faint accent wash for image placeholders and highlights. */
  accentWash: HexColor;
  /** Text color on an accent-filled field. */
  onAccent: HexColor;
  chartColors: HexColor[];
};

function channel(hex: HexColor, index: number): number {
  return parseInt(hex.slice(index * 2, index * 2 + 2), 16);
}

/** Blend `top` over `base`; `amount` 0 = base, 1 = top. */
export function mixHex(base: HexColor, top: HexColor, amount: number): HexColor {
  const t = Math.min(1, Math.max(0, amount));
  return [0, 1, 2]
    .map((i) => Math.round(channel(base, i) * (1 - t) + channel(top, i) * t))
    .map((v) => v.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
}

export function relativeLuminance(hex: HexColor): number {
  return wcagLuminance([channel(hex, 0) / 255, channel(hex, 1) / 255, channel(hex, 2) / 255]);
}

function readableOn(fill: HexColor): HexColor {
  return relativeLuminance(fill) > 0.42 ? "121316" : "FFFFFF";
}

function presetFromName(name: string | undefined): PresentationThemePreset | undefined {
  if (!name) return undefined;
  const key = name.trim().toLowerCase();
  if (key in PRESENTATION_THEME_PRESETS) return key as PresentationThemePreset;
  return LEGACY_PRESET_ALIASES[key];
}

/**
 * Resolve the effective preset. Tolerant of the model passing the preset name
 * in `theme` instead of `themePreset`, a retired name (aliased), or an unknown
 * name (falls back to studio).
 */
export function resolvePresentationThemePreset(spec: PresentationSpec): PresentationThemePreset {
  const presetFromTheme = typeof spec.theme === "string" ? spec.theme : undefined;
  return (
    presetFromName(spec.themePreset as string | undefined) ??
    presetFromName(presetFromTheme) ??
    DEFAULT_PRESET
  );
}

export function resolvePresentationTheme(spec: PresentationSpec): ResolvedPresentationTheme {
  const preset = resolvePresentationThemePreset(spec);
  const base = PRESENTATION_THEME_PRESETS[preset];
  const overrides: PresentationTheme =
    spec.theme && typeof spec.theme === "object" ? spec.theme : {};
  const background = normalizeHexColor(overrides.background, base.background);
  const accent = normalizeHexColor(overrides.accent, base.accent);
  const accentSecondary = normalizeHexColor(overrides.accentSecondary, base.accentSecondary);
  const textColor = normalizeHexColor(overrides.textColor, base.textColor);
  const mutedColor = normalizeHexColor(overrides.mutedColor, base.mutedColor);
  const dark = relativeLuminance(background) < 0.2;
  // Light card styles lift the card above the canvas (white); glass and rule
  // styles tint toward the text color so the surface reads on any background.
  const surface =
    base.style === "studio" && !dark
      ? mixHex(background, "FFFFFF", 0.85)
      : mixHex(background, textColor, dark ? 0.06 : 0.035);
  const chartColors = [accent, ...base.chartColors.filter((c) => c !== accent)];
  if (overrides.accentSecondary) chartColors.splice(1, 0, accentSecondary);
  return {
    preset,
    style: base.style,
    headingBold: base.headingBold,
    dark,
    background,
    accent,
    accentSecondary,
    textColor,
    mutedColor,
    headingFont: overrides.headingFont?.trim() || base.headingFont,
    bodyFont: overrides.bodyFont?.trim() || base.bodyFont,
    surface,
    hairline: mixHex(background, textColor, dark ? 0.16 : 0.13),
    rule: mixHex(background, textColor, dark ? 0.55 : 0.75),
    accentWash: mixHex(background, accent, dark ? 0.16 : 0.1),
    onAccent: readableOn(accent),
    chartColors: [...new Set(chartColors)]
  };
}
