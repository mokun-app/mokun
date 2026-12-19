/**
 * Type for the platform the window runs on. Chromium on Windows draws the
 * bundled faces without hinting and without macOS's stem dilation: Geist
 * shows grey one-pixel stems and reads thin, Pagella blurs — the more under
 * the prose stroke that thickens it on Linux. On Windows the UI face is set
 * one weight step heavier and prose takes the system's hinted Palatino
 * Linotype, the design the Mac client sets. The faces declared here come
 * after the bundled ones in `globals.css`, so they replace them.
 */

import type { DesktopPlatform } from "../../domain/capabilities.js";
import geistItalicUrl from "./fonts/GeistVariable-Italic.woff2";
import geistUrl from "./fonts/GeistVariable.woff2";
import { PROSE_BODY_CLASS, weights } from "./type-roles.js";

/** Added to every Geist weight on Windows. @provenance measured — Edge at
 *  125 % on Windows 11, 13 px: 400 drew grey stems, 450 solid ones, 500 read
 *  as medium. */
const WINDOWS_WEIGHT_LIFT = 50;

const STYLE_ID = "mokun-platform-type";

/** Palatino Linotype's local names (full name, then PostScript name). */
const PALATINO = {
  regular: ["Palatino Linotype", "PalatinoLinotype-Roman"],
  bold: ["Palatino Linotype Bold", "PalatinoLinotype-Bold"],
  italic: ["Palatino Linotype Italic", "PalatinoLinotype-Italic"]
} as const;

function geistFaces(): string[] {
  return Object.values(weights).flatMap((weight) =>
    (
      [
        ["normal", geistUrl],
        ["italic", geistItalicUrl]
      ] as const
    ).map(
      ([style, url]) =>
        `@font-face { font-family: "Geist Sans"; src: url("${url}") format("woff2-variations"); ` +
        `font-weight: ${weight}; font-style: ${style}; ` +
        `font-variation-settings: "wght" ${weight + WINDOWS_WEIGHT_LIFT}; font-display: swap; }`
    )
  );
}

/** The prose families of `globals.css` with the same descriptors, from the system face. */
function proseFaces(family: string, sizeAdjust: string | null): string[] {
  const faces = [
    [PALATINO.regular, "400", "normal"],
    [PALATINO.bold, "600 700", "normal"],
    [PALATINO.italic, "400", "italic"]
  ] as const;
  return faces.map(
    ([names, weight, style]) =>
      `@font-face { font-family: "${family}"; ` +
      `src: ${names.map((name) => `local("${name}")`).join(", ")}; ` +
      `font-weight: ${weight}; font-style: ${style}; ` +
      (sizeAdjust ? `size-adjust: ${sizeAdjust}; ` : "") +
      `font-display: swap; }`
  );
}

/** The stylesheet a platform adds over `globals.css`; empty where the bundled type stands. */
export function platformTypeCss(platform: DesktopPlatform): string {
  if (platform !== "windows") return "";
  return [
    ...geistFaces(),
    ...proseFaces("Mokun Prose", null),
    ...proseFaces("Mokun Prose Text", "105%"),
    `.${PROSE_BODY_CLASS} { -webkit-text-stroke: 0; letter-spacing: normal; }`
  ].join("\n");
}

/** Put the platform's stylesheet into the document, or take it out. */
export function applyPlatformType(platform: DesktopPlatform, doc: Document = document): void {
  const css = platformTypeCss(platform);
  const existing = doc.getElementById(STYLE_ID);
  if (!css) {
    existing?.remove();
    return;
  }
  const style = existing ?? doc.head.appendChild(doc.createElement("style"));
  style.id = STYLE_ID;
  style.textContent = css;
}
