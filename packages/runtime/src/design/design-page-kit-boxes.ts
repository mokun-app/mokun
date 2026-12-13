import type { HtmlElement } from "./design-html-tree.js";
import { CANVAS, type Box } from "./office-slide-html/units.js";

/**
 * The geometry of a deck slide: where its top-level elements sit on the stage.
 * A component snippet places each of them absolutely (inline `left` / `top` /
 * `width` / `height`) and a page built from it keeps those boxes while it
 * replaces the content; a look-alike written by hand does not land on them.
 */

/**
 * Two boxes are the same place when every side differs by at most this:
 * 0.8 % of the stage width, which absorbs rounding and a nudge to fit a longer
 * text and is far below the gap between two elements of one layout.
 * @provenance design
 */
const BOX_TOLERANCE_PX = 16;
/**
 * A slide is built from a snippet when it keeps at least this share of the
 * snippet's boxes: half, so that deleting the slots a page does not fill
 * (a third column, a footer line) does not undo the claim.
 * @provenance design
 */
const MIN_BOX_SHARE = 0.5;

const elementsOf = (node: HtmlElement): HtmlElement[] =>
  node.children.filter((child): child is HtmlElement => child.kind === "element");

/** A length in an inline style as canvas pixels (`px`, `%` of the stage, or a bare `0`). */
function length(style: string, property: string, stage: number): number | undefined {
  const match = new RegExp(
    `(?:^|;)\\s*${property}\\s*:\\s*(-?\\d+(?:\\.\\d+)?)\\s*(px|%)?\\s*(?:;|$)`,
    "i"
  ).exec(style);
  if (!match) return undefined;
  const value = Number(match[1]);
  if (match[2]?.toLowerCase() === "%") return (value / 100) * stage;
  return match[2] || value === 0 ? value : undefined;
}

/** The box an element declares in its inline style, or undefined when it does not place itself on all four sides. */
function placedBox(el: HtmlElement): Box | undefined {
  const style = el.attrs.get("style") ?? "";
  const x = length(style, "left", CANVAS.width);
  const y = length(style, "top", CANVAS.height);
  const w = length(style, "width", CANVAS.width);
  const h = length(style, "height", CANVAS.height);
  return x === undefined || y === undefined || w === undefined || h === undefined
    ? undefined
    : { x, y, w, h };
}

const coversStage = (box: Box): boolean =>
  box.w >= CANVAS.width - BOX_TOLERANCE_PX && box.h >= CANVAS.height - BOX_TOLERANCE_PX;

/**
 * The boxes of a slide's top-level elements that place themselves. A box that
 * covers the whole stage (a background) is left out: every slide has one, so it
 * says nothing about which snippet the slide came from.
 */
export function topLevelBoxes(slide: HtmlElement): Box[] {
  return elementsOf(slide)
    .map(placedBox)
    .filter((box): box is Box => box !== undefined && !coversStage(box));
}

const sameBox = (a: Box, b: Box): boolean =>
  Math.abs(a.x - b.x) <= BOX_TOLERANCE_PX &&
  Math.abs(a.y - b.y) <= BOX_TOLERANCE_PX &&
  Math.abs(a.w - b.w) <= BOX_TOLERANCE_PX &&
  Math.abs(a.h - b.h) <= BOX_TOLERANCE_PX;

/**
 * Does a slide with `present` boxes keep the geometry of a snippet with
 * `wanted`? Each present box answers for one wanted box. A snippet without
 * boxes of its own cannot be compared and is taken as kept.
 */
export function keepsGeometry(wanted: readonly Box[], present: readonly Box[]): boolean {
  if (wanted.length === 0) return true;
  const free = [...present];
  let kept = 0;
  for (const box of wanted) {
    const at = free.findIndex((candidate) => sameBox(box, candidate));
    if (at < 0) continue;
    free.splice(at, 1);
    kept += 1;
  }
  return kept / wanted.length >= MIN_BOX_SHARE;
}
