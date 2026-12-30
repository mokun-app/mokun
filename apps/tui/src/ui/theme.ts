/** The brand on a terminal. Text and grounds follow the terminal's own colours. */

import {
  getTerminalColorMode,
  parseColor,
  styleText,
  type Color,
  type EditorTheme,
  type MarkdownTheme,
  type TerminalColors,
  type TextStyle
} from "@earendil-works/pi-tui";

import { schemeFor } from "./scheme.js";

let scheme = schemeFor({});

export function followTerminal(colors: TerminalColors): void {
  scheme = schemeFor(colors);
}

/** Whether the terminal's ground is light, for what brings its own colours. */
export const isLight = (): boolean => scheme.light;
const plain = "NO_COLOR" in process.env;

function painter(of: () => TextStyle): (text: string) => string {
  return (text) => {
    if (!text) return "";
    const style = of();
    const { fg: _fg, bg: _bg, ...attributes } = style;
    const effective = plain ? attributes : style;
    return styleText(text, effective, getTerminalColorMode());
  };
}

const color = (value: string): Color => parseColor(value);
const styleOf = (part: "fg" | "bg", value: Color | null): TextStyle | null =>
  value && { [part]: value };

/** Whether the terminal said what it draws on; without it no foreign colour is safe to use. */
export const knowsGround = (): boolean => scheme.legible !== null;

/** Whether grounds are drawn at all: bands and the sidebar need another mark without them. */
export const drawsGrounds = (): boolean => !plain && scheme.band !== null;

/** Text in a syntax colour of the desktop's editor. */
export function inSyntaxColor(text: string, value: string, attributes: TextStyle = {}): string {
  return painter(() => ({
    ...attributes,
    ...styleOf("fg", scheme.legible?.(color(value)) ?? null)
  }))(text);
}

/** Quiet text without a known ground is left to the terminal's own dimming. */
const quiet = (of: () => Color | null) => painter(() => styleOf("fg", of()) ?? { dim: true });
/** A style that goes on behind parts of the text which bring one of their own. */
const beneath =
  (style: (text: string) => string) =>
  (text: string): string => {
    const [open = "", close = ""] = style("·").split("·");
    return open ? open + text.replaceAll(close, close + open) + close : text;
  };
const ground = (of: () => Color | null) => beneath(painter(() => styleOf("bg", of()) ?? {}));

export const paint = {
  /** Shapes: the wordmark, bars and dots. */
  brand: painter(() => ({ fg: scheme.brand })),
  accent: painter(() => ({ fg: scheme.accent })),
  accentBold: painter(() => ({ fg: scheme.accent, bold: true })),
  success: painter(() => ({ fg: scheme.success })),
  danger: painter(() => ({ fg: scheme.danger })),
  warning: painter(() => ({ fg: scheme.warning })),
  muted: quiet(() => scheme.muted),
  /** The same for drawn text: what has no colour of its own turns quiet. */
  mutedBeneath: beneath(quiet(() => scheme.muted)),
  faint: quiet(() => scheme.faint),
  /** From quiet text up to the terminal's own, for a light that passes through a line. */
  sheen: [0, 1, 2, 3].map((level) => quiet(() => scheme.sheen?.[level] ?? null)),
  bold: painter(() => ({ bold: true })),
  italic: painter(() => ({ italic: true })),
  inverse: painter(() => ({ inverse: true })),
  underline: painter(() => ({ underline: true })),
  /** What a search found, and the one of them it stands on. */
  found: painter(() => ({ fg: scheme.accent, underline: true })),
  foundHere: painter(() => ({ fg: scheme.accent, bold: true, inverse: true })),
  strike: painter(() => ({ strikethrough: true })),
  band: ground(() => scheme.band),
  /** Half-row shapes in the band's colour, which round a band off above and below. */
  bandEdge: painter(() => styleOf("fg", scheme.band) ?? {}),
  side: ground(() => scheme.side),
  sideEdge: painter(() => styleOf("fg", scheme.side) ?? {}),
  added: ground(() => scheme.added),
  removed: ground(() => scheme.removed),
  selected: ground(() => scheme.selected)
};

export const markdownTheme: MarkdownTheme = {
  heading: paint.accentBold,
  link: paint.accent,
  linkUrl: paint.muted,
  code: paint.accent,
  codeBlock: (text) => text,
  codeBlockBorder: paint.faint,
  quote: paint.muted,
  quoteBorder: paint.faint,
  hr: paint.faint,
  listBullet: paint.accent,
  bold: paint.bold,
  italic: paint.italic,
  strikethrough: paint.strike,
  underline: paint.underline
};

export const editorTheme: EditorTheme = {
  borderColor: paint.faint,
  selectList: {
    selectedPrefix: paint.accent,
    selectedText: paint.accentBold,
    description: paint.muted,
    scrollInfo: paint.muted,
    noMatch: paint.muted
  }
};
