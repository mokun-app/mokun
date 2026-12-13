import type { RawPageCapture, RawStyleSample } from "./design-website-page-script.js";

/**
 * Raw measurements of a captured page → the `extracted.json` a design-system
 * skill reads. Counting only: the most frequent value of each property per
 * element role, and the weighted palette / radii / spacing / type usage of the
 * whole page. Nothing here names a brand or guesses a token name — the role
 * keys are element semantics (`h1`, `button`, `link`, `paragraph`).
 */

export interface WeightedValue {
  value: string;
  /** Share of the page's weight for this kind of value (0–1), or a count. */
  weight: number;
}

export interface RoleSummary {
  samples: number;
  [property: string]: string | number | null;
}

export interface WebsiteTokens {
  schemaVersion: 1;
  url: string;
  finalUrl: string;
  capturedAt: string;
  title: string;
  lang: string;
  description: string;
  themeColor: string | null;
  page: { background: string | null; backgroundSource: string; text: string | null };
  roles: Record<string, RoleSummary>;
  palette: {
    backgrounds: WeightedValue[];
    text: WeightedValue[];
    borders: WeightedValue[];
    /** Saturated mid-tone colors the page uses, strongest first. */
    accents: WeightedValue[];
  };
  typography: {
    families: WeightedValue[];
    sizes: Array<{ size: string; weight: string; share: number }>;
    loadedFontFaces: Array<{ family: string; weight: string; style: string }>;
  };
  radii: WeightedValue[];
  shadows: WeightedValue[];
  spacing: { values: Array<{ px: number; count: number }>; baseUnitGuess: number | null };
  customProperties: { light: Record<string, string>; dark: Record<string, string> };
  stylesheets: string[];
}

const ROLE_PROPS = [
  "color",
  "backgroundColor",
  "borderColor",
  "borderRadius",
  "fontFamily",
  "fontSize",
  "fontWeight",
  "lineHeight",
  "letterSpacing",
  "paddingBlock",
  "paddingInline",
  "boxShadow",
  "textTransform",
  "textDecoration"
] as const satisfies ReadonlyArray<keyof RawStyleSample>;

/** The default value of a property on any element: reporting it would be noise. */
const EMPTY = new Set(["none", "normal", "0px", "start", ""]);

function mostFrequent(values: ReadonlyArray<string | null>): string | null {
  const counts = new Map<string, number>();
  for (const value of values) {
    if (value !== null && !EMPTY.has(value)) counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  let best: string | null = null;
  let bestCount = 0;
  for (const [value, count] of counts) {
    if (count > bestCount) [best, bestCount] = [value, count];
  }
  return best;
}

function summarizeRole(samples: readonly RawStyleSample[]): RoleSummary {
  const summary: RoleSummary = { samples: samples.length };
  for (const prop of ROLE_PROPS) summary[prop] = mostFrequent(samples.map((s) => s[prop]));
  return summary;
}

function top(map: Readonly<Record<string, number>>, count: number): Array<[string, number]> {
  return Object.entries(map)
    .sort((a, b) => b[1] - a[1])
    .slice(0, count);
}

function weighted(map: Readonly<Record<string, number>>, count: number): WeightedValue[] {
  const total = Object.values(map).reduce((sum, weight) => sum + weight, 0) || 1;
  return top(map, count).map(([value, weight]) => ({
    value,
    weight: Math.round((weight / total) * 1000) / 1000
  }));
}

/** `#rrggbb` or `rgba(r, g, b, a)` → channels, or null. */
export function parseColor(value: string): [number, number, number] | null {
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(value);
  if (hex) return [parseInt(hex[1]!, 16), parseInt(hex[2]!, 16), parseInt(hex[3]!, 16)];
  const rgb = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(value);
  return rgb ? [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])] : null;
}

/** HSL saturation and lightness (0–1) of a parsed color. */
function saturationLightness([r, g, b]: [number, number, number]): [number, number] {
  const [rn, gn, bn] = [r / 255, g / 255, b / 255];
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const lightness = (max + min) / 2;
  if (max === min) return [0, lightness];
  const delta = max - min;
  return [delta / (1 - Math.abs(2 * lightness - 1)), lightness];
}

const ACCENT_MIN_SATURATION = 0.35;
const ACCENT_LIGHTNESS = [0.15, 0.85] as const;

/** Saturated mid-tones across every color the page paints, weighted by where they appear. */
function accents(raw: RawPageCapture): WeightedValue[] {
  const merged: Record<string, number> = {};
  const spread = (map: Readonly<Record<string, number>>, factor: number) => {
    const total = Object.values(map).reduce((sum, weight) => sum + weight, 0) || 1;
    for (const [color, weight] of Object.entries(map)) {
      merged[color] = (merged[color] ?? 0) + (weight / total) * factor;
    }
  };
  spread(raw.backgrounds, 1);
  spread(raw.texts, 1);
  spread(raw.borders, 0.5);
  for (const role of ["button", "link"]) {
    for (const sample of raw.roles[role] ?? []) {
      for (const color of [sample.backgroundColor, sample.color]) {
        if (color) merged[color] = (merged[color] ?? 0) + 0.1;
      }
    }
  }
  const saturated = Object.fromEntries(
    Object.entries(merged).filter(([color]) => {
      const channels = parseColor(color);
      if (!channels) return false;
      const [saturation, lightness] = saturationLightness(channels);
      return (
        saturation >= ACCENT_MIN_SATURATION &&
        lightness >= ACCENT_LIGHTNESS[0] &&
        lightness <= ACCENT_LIGHTNESS[1]
      );
    })
  );
  return top(saturated, 5).map(([value, weight]) => ({
    value,
    weight: Math.round(weight * 1000) / 1000
  }));
}

/** Largest first: a page on an 8 px grid is also on a 4 px one. */
const BASE_UNITS = [8, 6, 5, 4] as const;
const BASE_UNIT_SHARE = 0.75;

/** The largest base unit that most of the page's spacing values are multiples of (a hint, not a token). */
function guessBaseUnit(values: ReadonlyArray<{ px: number; count: number }>): number | null {
  const total = values.reduce((sum, value) => sum + value.count, 0);
  if (total === 0) return null;
  return (
    BASE_UNITS.find((unit) => {
      const fit = values.filter((value) => value.px % unit === 0).reduce((s, v) => s + v.count, 0);
      return fit / total >= BASE_UNIT_SHARE;
    }) ?? null
  );
}

export function summarizeCapture(
  raw: RawPageCapture,
  meta: { url: string; finalUrl: string; capturedAt: string }
): WebsiteTokens {
  const roles = Object.fromEntries(
    Object.entries(raw.roles).map(([role, samples]) => [role, summarizeRole(samples)])
  );
  const sizeTotal = Object.values(raw.sizes).reduce((sum, weight) => sum + weight, 0) || 1;
  const spacingValues = top(raw.spacing, 14)
    .map(([px, count]) => ({ px: Number(px), count }))
    .sort((a, b) => a.px - b.px);
  return {
    schemaVersion: 1,
    ...meta,
    title: raw.title,
    lang: raw.lang,
    description: raw.description,
    themeColor: raw.themeColor,
    page: {
      background: raw.pageBackground.value,
      backgroundSource: raw.pageBackground.source,
      text: (roles.page?.color as string | null | undefined) ?? null
    },
    roles,
    palette: {
      backgrounds: weighted(raw.backgrounds, 8),
      text: weighted(raw.texts, 6),
      borders: weighted(raw.borders, 4),
      accents: accents(raw)
    },
    typography: {
      families: weighted(raw.families, 5),
      sizes: top(raw.sizes, 10).map(([key, weight]) => {
        const [size = "", fontWeight = ""] = key.split("|");
        return { size, weight: fontWeight, share: Math.round((weight / sizeTotal) * 1000) / 1000 };
      }),
      loadedFontFaces: raw.fontFaces.slice(0, 24)
    },
    radii: top(raw.radii, 6).map(([value, weight]) => ({ value, weight })),
    shadows: top(raw.shadows, 4).map(([value, weight]) => ({ value, weight })),
    spacing: { values: spacingValues, baseUnitGuess: guessBaseUnit(spacingValues) },
    customProperties: raw.customProperties,
    stylesheets: raw.stylesheets
  };
}
