/**
 * The box properties Edit mode offers beside text and color (padding, margin,
 * border radius, gap, display): the picked element reports them as computed
 * pixel values, the runtime accepts any safe CSS value for the listed
 * properties (`design/design-edit-properties.ts`). Pure helpers for the
 * numeric fields: one value, or one per side.
 */

export type BoxSide = "top" | "right" | "bottom" | "left";
export const BOX_SIDES: readonly BoxSide[] = ["top", "right", "bottom", "left"];

export type BoxSides = Record<BoxSide, string>;

/** The values the display menu offers (`none` is left out: the element could not be picked again). */
export const DISPLAY_VALUES = ["block", "inline", "inline-block", "flex", "inline-flex", "grid"];

const PIXELS = /^(-?\d*\.?\d+)px$/;

/** A pixel value as a number; `0` without a unit counts; null for anything else (auto, %, calc()). */
export function boxPixels(css: string): number | null {
  const text = css.trim();
  if (text === "0") return 0;
  const match = PIXELS.exec(text);
  return match ? Number(match[1]) : null;
}

/** A number of pixels as CSS, kept inside `[min, max]` and to two decimals. */
export function boxValue(pixels: number, min = 0, max = 999): string {
  const clamped = Math.min(max, Math.max(min, pixels));
  return `${Math.round(clamped * 100) / 100}px`;
}

/** Whitespace-separated parts of a value, keeping a function's arguments together. */
function parts(css: string): string[] {
  const found: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of css.trim()) {
    if (char === "(") depth += 1;
    if (char === ")") depth = Math.max(0, depth - 1);
    if (/\s/u.test(char) && depth === 0) {
      if (current) found.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  if (current) found.push(current);
  return found;
}

/** The four sides of a one- to four-value shorthand; null when it is not one. */
export function parseBoxSides(css: string): BoxSides | null {
  const [a, b = a, c = a, d = b] = parts(css);
  if (a === undefined || parts(css).length > 4) return null;
  return { top: a, right: b!, bottom: c!, left: d! };
}

/** The shortest shorthand that says the same as `sides`. */
export function boxShorthand(sides: BoxSides): string {
  const { top, right, bottom, left } = sides;
  if (top === right && right === bottom && bottom === left) return top;
  if (top === bottom && right === left) return `${top} ${right}`;
  if (right === left) return `${top} ${right} ${bottom}`;
  return `${top} ${right} ${bottom} ${left}`;
}

/** The shorthand with one side changed. */
export function withBoxSide(css: string, side: BoxSide, value: string): string {
  const sides = parseBoxSides(css) ?? { top: "0px", right: "0px", bottom: "0px", left: "0px" };
  return boxShorthand({ ...sides, [side]: value });
}

/** Whether the four sides differ, so the per-side fields start open. */
export function boxSidesDiffer(css: string): boolean {
  const sides = parseBoxSides(css);
  return sides !== null && new Set(Object.values(sides)).size > 1;
}

/** The first pixel value of a property that may carry two (a gap is `row column`). */
export function firstBoxPixels(css: string): number | null {
  const first = parts(css)[0];
  return first === undefined ? null : boxPixels(first);
}

/** The menu values for `current`: the standard ones, with an unlisted current value kept first. */
export function displayChoices(current: string): string[] {
  const value = current.trim();
  return !value || DISPLAY_VALUES.includes(value) ? DISPLAY_VALUES : [value, ...DISPLAY_VALUES];
}
