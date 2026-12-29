/**
 * The colours for one terminal, worked out from what it reports about itself. No theme is known by
 * name: every colour starts from the brand or the terminal's own text and moves until it reads.
 */

import {
  colorToRgb,
  indexedColor,
  mixColors,
  parseColor,
  type Color,
  type RgbColor,
  type TerminalColors
} from "@earendil-works/pi-tui";

import { DARK_PALETTE, LIGHT_PALETTE } from "../../../tauri-gui/src/ui/theme/palette.generated.js";

/** Least contrast of coloured and quiet text, and of shapes such as bars. @provenance design */
const CONTRAST = { quiet: 4, text: 3.4, shape: 1.8 };
/** How far a ground may take contrast from the terminal's own text. @provenance design */
const GROUND_KEEPS = 0.8;
/** How far the sidebar's ground stands off the chat's. @provenance design */
const SIDE_SHADE = { dark: 0.2, light: 0.04 };
/** Least contrast at which two grounds are told apart. @provenance design */
const GROUNDS_DIFFER = 1.03;
/** How strongly a changed line is tinted. @provenance design */
const CHANGE_TINT = 0.16;
/** Steps in which a colour moves until it reads. @provenance design */
const STEP = 0.05;

export interface Scheme {
  /** Moves a foreign colour until it reads here; null when the ground is unknown. */
  legible: ((color: Color) => Color) | null;
  light: boolean;
  brand: Color;
  accent: Color;
  success: Color;
  danger: Color;
  warning: Color;
  /** Null where the terminal said nothing: a guessed ground could swallow its text. */
  muted: Color | null;
  faint: Color | null;
  /** Steps from quiet text to the terminal's own. */
  sheen: readonly Color[] | null;
  band: Color | null;
  selected: Color | null;
  /** The sidebar's own ground, a shade off the chat's. */
  side: Color | null;
  /** The grounds of added and removed lines. */
  added: Color | null;
  removed: Color | null;
}

const BRAND = parseColor(DARK_PALETTE.accentFillBottom);
const BLACK = parseColor("#000000");
const WHITE = parseColor("#ffffff");

const mix = (from: Color, to: Color, share: number): Color => mixColors(from, to, share, "srgb");
const toColor = ({ r, g, b }: RgbColor): Color =>
  parseColor(
    `#${[r, g, b].map((part) => Math.round(part).toString(16).padStart(2, "0")).join("")}`
  );

function luminance(color: Color): number {
  const { r, g, b } = colorToRgb(color);
  const [red, green, blue] = [r, g, b].map((part) => {
    const share = part / 255;
    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** WCAG contrast ratio. */
export function contrast(one: Color, other: Color): number {
  const [low, high] = [luminance(one), luminance(other)].sort((a, b) => a - b) as [number, number];
  return (high + 0.05) / (low + 0.05);
}

/** The first mix on the way from `start` to `end` that passes, else the end. */
function until(start: Color, end: Color, passes: (color: Color) => boolean): Color {
  for (let share = 0; share < 1; share += STEP) {
    const candidate = mix(start, end, share);
    if (passes(candidate)) return candidate;
  }
  return end;
}

/** For a terminal that does not say: hues that stand on black and on white, and no grounds. */
const UNKNOWN: Scheme = {
  legible: null,
  light: false,
  brand: BRAND,
  accent: mix(BRAND, parseColor(LIGHT_PALETTE.accent), 0.35),
  success: indexedColor(2),
  danger: indexedColor(1),
  warning: indexedColor(3),
  muted: null,
  faint: null,
  sheen: null,
  band: null,
  selected: null,
  side: null,
  added: null,
  removed: null
};

export function schemeFor({ background, foreground }: TerminalColors): Scheme {
  if (!background) return UNKNOWN;
  const ground = toColor(background);
  const light = contrast(ground, BLACK) > contrast(ground, WHITE);
  const palette = light ? LIGHT_PALETTE : DARK_PALETTE;
  const ink = foreground ? toColor(foreground) : parseColor(palette.ink);
  const own = contrast(ink, ground);
  const pole = light ? BLACK : WHITE;

  // Apricot warms a light ground; over a dark, coloured one it turns muddy, so there the theme's
  // own text colour lifts the ground and the brand is only a trace.
  const lift = (share: number): Color =>
    light ? mix(ground, BRAND, share) : mix(mix(ground, ink, share * 0.75), BRAND, share * 0.25);
  const keepsText = (color: Color): boolean => contrast(ink, color) >= own * GROUND_KEEPS;
  const tint = (share: number): Color => until(lift(share), ground, keepsText);
  const change = (hue: string): Color =>
    until(mix(ground, parseColor(hue), CHANGE_TINT), ground, keepsText);
  const band = tint(0.1);
  const shade = light ? mix(ground, ink, SIDE_SHADE.light) : mix(ground, BLACK, SIDE_SHADE.dark);
  // Below black there is no darker shade, so there the sidebar is the lighter one.
  const side = contrast(shade, ground) >= GROUNDS_DIFFER ? shade : tint(0.05);
  const reads = (least: number) => (color: Color) =>
    Math.min(...[ground, band, side].map((under) => contrast(color, under))) >= least;
  const text = (color: Color): Color => until(color, pole, reads(CONTRAST.text));
  const muted = until(mix(ink, ground, 0.4), ink, reads(CONTRAST.quiet));
  return {
    legible: text,
    light,
    brand: until(BRAND, pole, reads(CONTRAST.shape)),
    // Through the brand's own darker shade first, which keeps the hue.
    accent: light
      ? text(until(BRAND, parseColor(palette.accent), reads(CONTRAST.text)))
      : text(BRAND),
    success: text(parseColor(palette.success)),
    danger: text(parseColor(palette.danger)),
    warning: text(parseColor(palette.warning)),
    muted,
    sheen: [0.25, 0.5, 0.75, 1].map((share) => mix(muted, ink, share)),
    faint: mix(ink, ground, 0.72),
    band,
    selected: tint(0.26),
    side,
    added: change(palette.success),
    removed: change(palette.danger)
  };
}
