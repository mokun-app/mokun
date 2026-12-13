import type { DesignFontFace } from "./design-system-tokens.js";

/**
 * A design project's theme — the roles every renderer needs read from the
 * project's design-system tokens: colors (page, surface, ink, accent, status,
 * focus ring), chart series, shadows, spacing, font stacks and files, radii —
 * per theme where the system declares more than one. A disk fact: no model
 * input, no prose. Roles come from token identifiers (the shared `tokens.css`
 * schema of the design pack: `--bg`, `--surface`, `--fg`, `--muted`,
 * `--border`, `--accent`, `--chart-1`, `--shadow-md`, `--space-4`, …, plus the
 * common identifier spellings below); DESIGN.md prose is never parsed.
 */

export const DESIGN_THEME_COLOR_ROLES = [
  "bg",
  "surface",
  "fg",
  "fg-2",
  "muted",
  "border",
  "accent",
  "accent-on",
  "success",
  "success-on",
  "warn",
  "warn-on",
  "danger",
  "danger-on",
  "focus"
] as const;

export type DesignThemeColorRole = (typeof DESIGN_THEME_COLOR_ROLES)[number];

/** A token as declared: its identifier (`--shadow-md`) and value. */
export interface DesignThemeToken {
  name: string;
  value: string;
}

/**
 * One theme of the system. Color values as written (CSS color strings),
 * `var()` aliases resolved; optional keys only when the system declares them.
 */
export type DesignThemePalette = Partial<Record<DesignThemeColorRole, string>> & {
  /** Chart / data series colors in their declared order (`--chart-1..n`, `--data-1..n`, …). */
  series?: string[];
  /** Elevation shadows in declared order (`--shadow-*`, `--elev-*`). */
  shadows?: DesignThemeToken[];
  /** The system's other colors (no role), in declared order — its own hues. */
  others?: DesignThemeToken[];
  /** A focus ring written as a whole `box-shadow` (`--focus-ring: 0 0 0 3px …`). */
  focusRing?: string;
};

export type DesignThemeFontRole = "body" | "display" | "mono";

/** Token identifiers per role (as a page writes them: `--ink`), from the base theme. */
export interface DesignThemeNames {
  colors: Partial<Record<DesignThemeColorRole, string>>;
  series: string[];
  shadows: string[];
  focusRing?: string;
  spacing: string[];
  radii: string[];
  fonts: Partial<Record<DesignThemeFontRole, string>>;
  others: string[];
}

export interface DesignSystemTheme {
  /** The base palette first, then alternates the system declares (e.g. a dark block or theme). */
  palettes: DesignThemePalette[];
  fonts: Partial<Record<DesignThemeFontRole, string>>;
  radii: { sm?: string; md?: string; lg?: string };
  /** The spacing scale in declared order. */
  spacing?: DesignThemeToken[];
  /** Font files the tokens declare (`@font-face`, `type.fonts`), `src` relative to the token file. */
  fontFaces?: DesignFontFace[];
  /** Selectors of a stylesheet's alternate theme blocks (`:root[data-theme="dark"]`), as written. */
  themeSelectors?: string[];
  names?: DesignThemeNames;
}

export interface ProjectDesignSystemTheme extends DesignSystemTheme {
  /** Where the tokens came from: a path relative to the project root, or `pack:<id>`. */
  source: string;
}
