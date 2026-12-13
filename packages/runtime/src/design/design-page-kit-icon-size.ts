import type { HtmlElement } from "./design-html-tree.js";
import { ICON_MAX_SIDE_FRACTION } from "./design-system-icons.js";
import { CANVAS } from "./office-slide-html/units.js";

/** Is an element on a deck page icon-sized, by the size it declares? */

/**
 * Longest side of an icon on the deck canvas: the importer's rule for what
 * counts as an icon, on the stage's height.
 * @provenance derived
 */
const ICON_MAX_PX = Math.round(ICON_MAX_SIDE_FRACTION * CANVAS.height);
/**
 * An svg that declares no size and sits on a viewBox this small or smaller is
 * a glyph grid (the usual 16 / 20 / 24 / 32 / 48 icon boxes), not artwork.
 * @provenance design
 */
const GLYPH_VIEWBOX_MAX = 64;
function pixels(value: string | undefined): number | undefined {
  const match = /^\s*(\d+(?:\.\d+)?)\s*(?:px)?\s*$/i.exec(value ?? "");
  return match ? Number(match[1]) : undefined;
}

/** The size an element declares on one side, in its attribute or its style (the last declaration wins; `cascade` is the style text when rules add to the inline one). */
function declaredSide(
  el: HtmlElement,
  side: "width" | "height",
  cascade?: string
): number | undefined {
  const declarations = [
    ...(cascade ?? el.attrs.get("style") ?? "").matchAll(
      new RegExp(`(?:^|;)\\s*${side}\\s*:\\s*([^;]+)`, "gi")
    )
  ];
  return pixels(declarations.at(-1)?.[1]) ?? pixels(el.attrs.get(side));
}

function viewBoxSides(el: HtmlElement): [number, number] | undefined {
  const box = (el.attrs.get("viewbox") ?? "")
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  const [width, height] = [box[2], box[3]];
  return box.length === 4 && width !== undefined && height !== undefined && width > 0 && height > 0
    ? [width, height]
    : undefined;
}

/**
 * Is the element icon-sized, by what it declares (an svg without a size: by
 * its viewBox, else by the viewBox of the symbol it draws through `via`)?
 */
export function iconSized(el: HtmlElement, via?: HtmlElement, cascade?: string): boolean {
  const sides = [declaredSide(el, "width", cascade), declaredSide(el, "height", cascade)].filter(
    (side): side is number => side !== undefined
  );
  if (sides.length > 0) return sides.every((side) => side > 0 && side <= ICON_MAX_PX);
  const box = el.tag === "svg" ? (viewBoxSides(el) ?? (via && viewBoxSides(via))) : undefined;
  return box !== undefined && box[0] <= GLYPH_VIEWBOX_MAX && box[1] <= GLYPH_VIEWBOX_MAX;
}

export const isSvgSource = (src: string): boolean =>
  /^data:image\/svg/i.test(src) || /\.svg$/i.test(src.replace(/[?#].*$/, ""));
