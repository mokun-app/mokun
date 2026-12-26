/**
 * Whiteboard colors: the sticky and ink palettes, default ground and text
 * color, color reading and contrast. Browser-safe.
 */

import { contrastRatio, type Rgb } from "../utils/design-system-contrast.js";

/** Sticky paper colors by name (the model may say "yellow"). */
export const WHITEBOARD_STICKY_COLORS: Record<string, string> = {
  yellow: "#fef3bd",
  orange: "#ffd8a8",
  pink: "#fcc2d7",
  purple: "#e5dbff",
  blue: "#d0ebff",
  green: "#d3f9d8",
  gray: "#e9ecef"
};

export const WHITEBOARD_DEFAULT_TEXT_COLOR = "#1a1a1a";
/** Warm paper. Invalid colors fall back here; an explicit `#rrggbb` is kept. */
export const WHITEBOARD_DEFAULT_BOARD_COLOR = "#f4f0e8";

const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;
const SHORT_HEX_RE = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i;

/** Named colors as paper (fills: shapes, notes, the board) — the sticky palette. */
const PAPER_NAMES: Record<string, string> = {
  ...WHITEBOARD_STICKY_COLORS,
  red: "#ffc9c9",
  white: "#ffffff",
  black: "#1a1a1a"
};
/** Named colors as ink (text, lines, connectors, pen) — readable on paper. */
const INK_NAMES: Record<string, string> = {
  yellow: "#e39a12",
  orange: "#e0501a",
  pink: "#d63d87",
  purple: "#6d4dd3",
  blue: "#2f6fde",
  green: "#2e9d57",
  gray: "#5f6b7a",
  red: "#e03131",
  white: "#ffffff",
  black: "#1a1a1a"
};

/**
 * `#rrggbb`, `#rgb`, or a palette name (`pink`) — a name is paper for fills
 * and ink for text and lines, so "make it pink" never needs a guessed hex.
 * Anything else drops to the given fallback.
 */
export function normalizeWhiteboardColor(
  value: unknown,
  fallback: string,
  role: "paper" | "ink" = "paper"
): string {
  if (typeof value !== "string") return fallback;
  const text = value.trim().toLowerCase();
  if (HEX_COLOR_RE.test(text)) return text;
  const short = SHORT_HEX_RE.exec(text);
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`;
  const names = role === "ink" ? INK_NAMES : PAPER_NAMES;
  return Object.hasOwn(names, text) ? names[text]! : fallback;
}

/** The palette names, as a model may send them (same set for paper and ink). */
export const WHITEBOARD_COLOR_NAMES = Object.keys(INK_NAMES);

/** True when `normalizeWhiteboardColor` reads `value` without falling back. */
export function isWhiteboardColor(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const text = value.trim().toLowerCase();
  return HEX_COLOR_RE.test(text) || SHORT_HEX_RE.test(text) || Object.hasOwn(PAPER_NAMES, text);
}

/** The palette name a stored hex came from (as paper or as ink), so a kind change can repaint it in its new role. */
export function whiteboardColorName(hex: string): string | undefined {
  const value = hex.toLowerCase();
  return WHITEBOARD_COLOR_NAMES.find(
    (name) => PAPER_NAMES[name] === value || INK_NAMES[name] === value
  );
}

const hexChannels = (hex: string): Rgb => {
  const n = Number.parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

/** WCAG contrast of two `#rrggbb` colors: 1 (same) … 21 (black on white). */
export function whiteboardContrast(a: string, b: string): number {
  return contrastRatio(hexChannels(a), hexChannels(b));
}
