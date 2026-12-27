/** The shared palette on a terminal. Body text keeps the terminal's own colour. */

import {
  getTerminalColorMode,
  parseColor,
  styleText,
  type Color,
  type EditorTheme,
  type MarkdownTheme,
  type TextStyle
} from "@earendil-works/pi-tui";

import { DARK_PALETTE, LIGHT_PALETTE } from "../../../tauri-gui/src/ui/theme/palette.generated.js";

const chosen = process.env.MOKUN_TUI_THEME;
let palette = chosen === "light" ? LIGHT_PALETTE : DARK_PALETTE;

/** Takes the palette that reads on the terminal's background, unless one was set by hand. */
export function followBackground({ r, g, b }: { r: number; g: number; b: number }): void {
  if (chosen) return;
  // Rec. 601 luma, over half of full brightness is a light ground.
  palette = r * 299 + g * 587 + b * 114 > 127_500 ? LIGHT_PALETTE : DARK_PALETTE;
}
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

export const paint = {
  accent: painter(() => ({ fg: color(palette.accent) })),
  accentBold: painter(() => ({ fg: color(palette.accent), bold: true })),
  success: painter(() => ({ fg: color(palette.success) })),
  danger: painter(() => ({ fg: color(palette.danger) })),
  warning: painter(() => ({ fg: color(palette.warning) })),
  muted: painter(() => ({ fg: color(palette.inkMuted) })),
  faint: painter(() => ({ fg: color(palette.border) })),
  bold: painter(() => ({ bold: true })),
  italic: painter(() => ({ italic: true })),
  inverse: painter(() => ({ inverse: true })),
  underline: painter(() => ({ underline: true })),
  strike: painter(() => ({ strikethrough: true })),
  userBand: painter(() => ({ bg: color(palette.panelMuted) })),
  selected: painter(() => ({ bg: color(palette.rowSelectedFill), bold: true }))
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
