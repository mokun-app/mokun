/**
 * The app's own look for HTML the runtime draws itself (the OAuth landing page): one token block
 * built from the generated palette, so a palette edit in `contracts/palette.json` reaches these
 * pages without touching their stylesheets.
 */

import { APP_PALETTE } from "./app-palette.generated.js";

export type AppPaletteMode = "light" | "dark";

/** Page token -> palette role. `accent` is the text/line orange; fills use `accent-fill` + `on-accent`. */
const TOKEN_ROLES = {
  bg: "windowBackground",
  panel: "panelBackground",
  "panel-muted": "panelMuted",
  border: "border",
  accent: "accent",
  "accent-fill": "accentFill",
  "on-accent": "onAccent",
  success: "success",
  danger: "danger",
  warning: "warning",
  ink: "ink",
  "ink-secondary": "inkSecondary",
  "ink-muted": "inkMuted"
} as const;

/** One mode's tokens as `name:value` pairs (no braces). */
export function appPaletteTokens(mode: AppPaletteMode): string {
  const palette = APP_PALETTE[mode];
  return Object.entries(TOKEN_ROLES)
    .map(([token, role]) => `--${token}:${palette[role]}`)
    .join(";");
}

/** `:root` carries light; dark follows `prefers-color-scheme`. */
export function appPaletteCss(): string {
  return `:root{${appPaletteTokens("light")}}@media (prefers-color-scheme:dark){:root{${appPaletteTokens("dark")}}}`;
}
