/**
 * The specimen card of a design system: its name in its display font, the
 * palette, a type sample and a button, drawn from the system's tokens.
 */

import { isBalancedCssValue, isSafeCssPiece } from "../tools/chart/design-css-value.js";
import { designStrings } from "./design-locale-strings.js";
import type { DesignPackSystem } from "./design-pack.js";
import type { DesignThemePalette } from "./design-system-theme-types.js";

const escapeHtml = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * A CSS value from a token file, kept out of the surrounding rule: it cannot
 * close the rule or the style element, and its quotes close (a font stack
 * names its families in quotes).
 */
const cssValue = (value: string | undefined): string | undefined =>
  value && isSafeCssPiece(value) && isBalancedCssValue(value) ? value.trim() : undefined;

/** The specimen card of one system: plain HTML, the system's own stylesheet first. */
export function designSystemSpecimenHtml(input: {
  system: Pick<DesignPackSystem, "title" | "summary" | "swatches">;
  palette: DesignThemePalette;
  fonts: { body?: string; display?: string; mono?: string };
  radius?: string;
  /** The system's token stylesheet (its `@font-face` rules load fonts beside it). */
  stylesheet?: string;
  /** `@font-face` rules for the families the stylesheet names without a file (`stylesheetFontFaces`). */
  fontFaces?: string;
  /** The button's label, in the viewer's language (`design-locale-strings.ts`). */
  buttonLabel?: string;
}): string {
  const { palette, fonts, system } = input;
  const swatch = (index: number): string | undefined => system.swatches[index];
  const bg = cssValue(palette.bg) ?? "#ffffff";
  const fg = cssValue(palette.fg) ?? "#111111";
  const accent = cssValue(palette.accent) ?? swatch(0) ?? fg;
  const strip = [
    ...new Set(
      [
        palette.bg,
        palette.surface,
        palette.fg,
        palette.accent,
        palette.success,
        palette.warn,
        palette.danger,
        ...system.swatches
      ]
        .map(cssValue)
        .filter((value): value is string => Boolean(value))
    )
  ].slice(0, 8);
  const display = cssValue(fonts.display) ?? cssValue(fonts.body) ?? "Georgia, serif";
  const body = cssValue(fonts.body) ?? "system-ui, sans-serif";
  const radius = cssValue(input.radius) ?? "8px";
  return `<!doctype html><html><head><meta charset="utf-8">
<style>${[input.fontFaces, input.stylesheet]
    .filter(Boolean)
    .join("\n")
    .replace(/<\/style/gi, "<\\/style")}</style>
<style>
  html, body { margin: 0; height: 100%; }
  body { background: ${bg}; color: ${fg}; font-family: ${body}; }
  .card { box-sizing: border-box; height: 100%; padding: 72px 80px; display: flex; flex-direction: column; gap: 36px; }
  h1 { margin: 0; font-family: ${display}; font-size: 104px; line-height: 1.02; letter-spacing: -0.02em; font-weight: 600;
       overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
  .summary { margin: 0; font-size: 26px; line-height: 1.4; color: ${cssValue(palette.muted) ?? fg}; max-width: 980px;
       overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
  .strip { display: flex; height: 120px; border-radius: ${radius}; overflow: hidden;
       border: 1px solid ${cssValue(palette.border) ?? "rgba(0,0,0,.12)"}; }
  .strip span { flex: 1; }
  .row { margin-top: auto; display: flex; align-items: center; gap: 40px; }
  .aa { font-family: ${display}; font-size: 120px; line-height: 1; }
  .type { display: flex; flex-direction: column; gap: 8px; font-size: 28px; }
  .type .mono { font-family: ${cssValue(fonts.mono) ?? "ui-monospace, monospace"}; font-size: 22px; opacity: .8; }
  .button { margin-left: auto; padding: 22px 44px; border-radius: ${radius}; background: ${accent};
       color: ${cssValue(palette["accent-on"]) ?? bg}; font-size: 28px; font-weight: 600; }
</style></head><body><div class="card">
<h1>${escapeHtml(system.title)}</h1>
${system.summary ? `<p class="summary">${escapeHtml(system.summary)}</p>` : ""}
<div class="strip">${strip.map((color) => `<span style="background:${color}"></span>`).join("")}</div>
<div class="row"><div class="aa">Aa</div>
<div class="type"><div>ABCDEFGHIJKLM abcdefghijklm</div><div class="mono">0123456789 {}[]()</div></div>
<div class="button">${escapeHtml(input.buttonLabel ?? designStrings().specimenButton)} →</div></div>
</div></body></html>`;
}
