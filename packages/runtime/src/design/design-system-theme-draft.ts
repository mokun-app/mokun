import type { DesignTokenCssBlock } from "./design-system-tokens.js";
import {
  DESIGN_THEME_COLOR_ROLES,
  type DesignSystemTheme,
  type DesignThemeColorRole,
  type DesignThemeFontRole,
  type DesignThemeNames,
  type DesignThemePalette,
  type DesignThemeToken
} from "./design-system-theme-types.js";

/** Token identifiers → role. Canonical names (the role itself) win over these spellings. */
const COLOR_ALIASES: Readonly<Record<string, DesignThemeColorRole>> = {
  background: "bg",
  card: "surface",
  panel: "surface",
  paper: "surface",
  foreground: "fg",
  ink: "fg",
  text: "fg",
  fg2: "fg-2",
  ink2: "fg-2",
  "ink-2": "fg-2",
  "text-2": "fg-2",
  "text-secondary": "fg-2",
  "ink-muted": "muted",
  "text-muted": "muted",
  ink3: "muted",
  "ink-3": "muted",
  fg3: "muted",
  "fg-3": "muted",
  "text-3": "muted",
  "text-tertiary": "muted",
  line: "border",
  divider: "border",
  hairline: "border",
  stroke: "border",
  primary: "accent",
  pri: "accent",
  brand: "accent",
  "on-accent": "accent-on",
  "on-primary": "accent-on",
  "pri-ink": "accent-on",
  "primary-ink": "accent-on",
  "accent-ink": "accent-on",
  "primary-foreground": "accent-on",
  "accent-foreground": "accent-on",
  positive: "success",
  warning: "warn",
  error: "danger",
  negative: "danger",
  destructive: "danger",
  ring: "focus",
  "focus-ring": "focus"
};

export const FONT_ROLES: Readonly<Record<string, DesignThemeFontRole>> = {
  body: "body",
  sans: "body",
  text: "body",
  display: "display",
  heading: "display",
  headline: "display",
  mono: "mono",
  code: "mono"
};

const RADIUS_ROLES: Readonly<Record<string, keyof DesignSystemTheme["radii"]>> = {
  sm: "sm",
  md: "md",
  lg: "lg",
  "": "md"
};

/** Identifier parts of chart / data series tokens (`--chart-3`, `--data-1`, `--chart-blue`). */
const SERIES_NUMBERED = /^(?:chart|data|series|viz|dataviz|categorical|category|cat)-?(\d{1,2})$/;
const SERIES_NAMED = /^(?:chart|dataviz|categorical)-([a-z][a-z0-9-]*)$/;
/** A chart token that names the chart's chrome, not a series. */
const SERIES_CHROME =
  /^(?:bg|background|surface|fg|text|ink|grid|axis|border|line|label|muted|tooltip)(?:-|$)/;
const SHADOW_KEY = /^(?:shadow|elev|elevation)(?:-.+)?$/;
const SPACING_KEY = /^(?:space|spacing|gap|gutter)(?:-.+)?$/;
/** A box-shadow value: at least two lengths in a row (`0 4px …`). */
const SHADOW_VALUE = /(?:^|[\s,])-?\d*\.?\d+(?:px|rem|em)?\s+-?\d*\.?\d+(?:px|rem|em)?/;
const LENGTH_VALUE = /^-?\d*\.?\d+(?:px|rem|em)?$/;
/** A plain color literal (hex, rgb/hsl/oklch functions) — a categorical candidate. */
const COLOR_VALUE = /^(?:#[0-9a-f]{3,8}|(?:rgba?|hsla?|oklch|oklab|lab|lch)\([^()]*\))$/i;

export const tokenKey = (name: string): string =>
  name
    .trim()
    .toLowerCase()
    .replace(/^--/, "")
    .replace(/^colou?rs?[-.]/, "");

export function colorRole(name: string): { role: DesignThemeColorRole; canonical: boolean } | null {
  const key = tokenKey(name);
  if ((DESIGN_THEME_COLOR_ROLES as readonly string[]).includes(key)) {
    return { role: key as DesignThemeColorRole, canonical: true };
  }
  const alias = COLOR_ALIASES[key];
  return alias ? { role: alias, canonical: false } : null;
}

export const VAR_RE = /var\(\s*--([A-Za-z0-9_-]+)\s*(?:,\s*([^()]*(?:\([^()]*\))?[^()]*))?\)/;

/** Resolve `var(--x[, fallback])` through `lookup`; null when an alias stays open. */
export function resolveVars(
  value: string,
  lookup: (name: string) => string | undefined
): string | null {
  let current = value;
  for (let depth = 0; depth < 8 && VAR_RE.test(current); depth += 1) {
    current = current.replace(VAR_RE, (_all, name: string, fallback: string | undefined) => {
      const next = lookup(name) ?? fallback?.trim();
      return next ?? "\u0000";
    });
  }
  return current.includes("\u0000") || VAR_RE.test(current) ? null : current.trim();
}

export const isBaseBlock = (block: DesignTokenCssBlock): boolean =>
  block.path.length === 1 &&
  block.path[0]!.split(",").some((selector) =>
    // The last word: a Markdown file's prose before a fenced `:root {` is no selector.
    [":root", "html", ":host"].includes(selector.trim().split(/\s+/).pop() ?? "")
  );

/**
 * A block that switches the whole page to another theme — a color-scheme
 * query or a theme attribute / class on the root — not a component's own
 * custom properties.
 */
export const isThemeBlock = (block: DesignTokenCssBlock): boolean =>
  block.path.some((selector) =>
    /prefers-color-scheme|\[data-(?:theme|color-scheme|mode|scheme)\b|(?:^|[\s,:(])\.(?:dark|light|theme-[\w-]+)\b/i.test(
      selector
    )
  );

/** What a token family says about its members, whatever their own names (`tokens.json`). */
export type FamilyKind = "series" | "shadow" | "spacing" | "radius" | null;

export function familyKind(name: string): FamilyKind {
  const key = name.trim().toLowerCase();
  if (/^(?:charts?|data|dataviz|series|categorical)$/.test(key)) return "series";
  if (/^(?:shadows?|elevations?|elev)$/.test(key)) return "shadow";
  if (/^(?:spacing|spaces?|space-scale)$/.test(key)) return "spacing";
  if (/^(?:border-)?radi(?:us|i)$/.test(key)) return "radius";
  return null;
}

/** One theme's tokens read in declared order; `wide` collects the theme-wide roles (base only). */
export interface ThemeDraft {
  palette: DesignThemePalette;
  canonical: Set<DesignThemeColorRole>;
  numbered: Array<[number, string, string]>;
  named: Array<[string, string]>;
  wide: { theme: DesignSystemTheme; names: DesignThemeNames; radii: DesignThemeToken[] } | null;
}

export function newDraft(wide: DesignSystemTheme | null): ThemeDraft {
  return {
    palette: {},
    canonical: new Set(),
    numbered: [],
    named: [],
    wide: wide
      ? {
          theme: wide,
          names: {
            colors: {},
            series: [],
            shadows: [],
            spacing: [],
            radii: [],
            fonts: {},
            others: []
          },
          radii: []
        }
      : null
  };
}

/** Assign one token to its role; a canonical color name replaces an alias, never the reverse. */
export function collectToken(
  draft: ThemeDraft,
  name: string,
  raw: string,
  kind: FamilyKind = null,
  /** The value restates another token (`var(--x)`): never one of the system's own hues. */
  aliased = false
): void {
  const value = raw.trim();
  if (!value) return;
  const key = tokenKey(name);
  const id = `--${name.trim().replace(/^--/, "")}`;
  const names = draft.wide?.names;
  const color = kind === null ? colorRole(name) : null;
  if (color?.role === "focus" && SHADOW_VALUE.test(value)) {
    if (draft.palette.focusRing === undefined) {
      draft.palette.focusRing = value;
      if (names) names.focusRing = id;
    }
    return;
  }
  if (color) {
    if (draft.canonical.has(color.role) && !color.canonical) return;
    draft.palette[color.role] = value;
    if (color.canonical) draft.canonical.add(color.role);
    if (names) names.colors[color.role] = id;
    return;
  }
  const numbered = SERIES_NUMBERED.exec(key);
  const named = SERIES_NAMED.exec(key);
  if (kind === "series" || numbered || (named && !SERIES_CHROME.test(named[1]!))) {
    if (numbered) draft.numbered.push([Number(numbered[1]), value, id]);
    else draft.named.push([value, id]);
    return;
  }
  if ((kind === "shadow" || SHADOW_KEY.test(key)) && SHADOW_VALUE.test(value)) {
    (draft.palette.shadows ??= []).push({ name: id, value });
    names?.shadows.push(id);
    return;
  }
  const wide = draft.wide;
  if (wide) {
    const font = /^font-(.+)$/.exec(key)?.[1];
    if (font && FONT_ROLES[font]) {
      const role = FONT_ROLES[font];
      if (wide.theme.fonts[role] === undefined) {
        wide.theme.fonts[role] = value;
        wide.names.fonts[role] = id;
      }
      return;
    }
    if ((kind === "radius" || /^radius(?:-|$)/.test(key)) && LENGTH_VALUE.test(value)) {
      wide.radii.push({ name: id, value });
      wide.names.radii.push(id);
      return;
    }
    if ((kind === "spacing" || SPACING_KEY.test(key)) && LENGTH_VALUE.test(value)) {
      (wide.theme.spacing ??= []).push({ name: id, value });
      wide.names.spacing.push(id);
      return;
    }
  }
  if (kind === null && !aliased && COLOR_VALUE.test(value)) {
    (draft.palette.others ??= []).push({ name: id, value });
    names?.others.push(id);
  }
}

const px = (value: string): number => {
  const length = /^(-?\d*\.?\d+)(px|rem|em)?$/.exec(value.trim());
  return length ? Number(length[1]) * (length[2] && length[2] !== "px" ? 16 : 1) : NaN;
};

/** Radii: `sm` / `md` / `lg` by name, else positions on the sorted scale (a lone radius is `md`). */
export function resolveRadii(tokens: readonly DesignThemeToken[]): DesignSystemTheme["radii"] {
  const radii: DesignSystemTheme["radii"] = {};
  for (const token of tokens) {
    const role = RADIUS_ROLES[tokenKey(token.name).replace(/^radius-?/, "")];
    if (role) radii[role] ??= token.value;
  }
  const scale = tokens
    .filter(
      (token) => Number.isFinite(px(token.value)) && px(token.value) > 0 && px(token.value) < 999
    )
    .sort((a, b) => px(a.value) - px(b.value));
  if (scale.length === 1) radii.md ??= scale[0]!.value;
  else if (scale.length > 1) {
    const at = (share: number): string => scale[Math.round((scale.length - 1) * share)]!.value;
    // A short scale is its own sm / md / lg; a long one keeps its extremes (keys, windows) out.
    const [sm, lg] = scale.length <= 3 ? [0, 1] : [0.25, 0.75];
    radii.sm ??= at(sm);
    radii.md ??= at(0.5);
    radii.lg ??= at(lg);
  }
  return radii;
}

export function finishDraft(draft: ThemeDraft): DesignThemePalette {
  const series = [
    ...draft.numbered.sort((a, b) => a[0] - b[0]).map(([, value, id]) => [value, id] as const),
    ...draft.named
  ];
  if (series.length > 0) draft.palette.series = series.map(([value]) => value);
  const wide = draft.wide;
  if (wide) {
    wide.names.series = series.map(([, id]) => id);
    wide.theme.radii = resolveRadii(wide.radii);
    wide.theme.names = wide.names;
  }
  return draft.palette;
}

export const hasPalette = (palette: DesignThemePalette): boolean => Object.keys(palette).length > 0;

export const hasTheme = (theme: DesignSystemTheme): boolean =>
  theme.palettes.length > 0 ||
  Object.keys(theme.fonts).length > 0 ||
  Object.keys(theme.radii).length > 0 ||
  (theme.spacing?.length ?? 0) > 0;

export const samePalette = (a: DesignThemePalette, b: DesignThemePalette): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

export const emptyTheme = (): DesignSystemTheme => ({ palettes: [], fonts: {}, radii: {} });
