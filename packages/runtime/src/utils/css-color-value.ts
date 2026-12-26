/** Reading the value of a CSS color declaration as one opaque sRGB color. */

import { fromOklabLinear, toOklab } from "./oklab.js";
import { encode, mapRgb, type Rgb } from "./srgb-color.js";

export type ColorEnv = ReadonlyMap<string, string>;

/** Top-level comma-separated parts of a function's arguments. */
function splitArguments(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "(") depth++;
    else if (text[i] === ")") depth--;
    else if (text[i] === "," && depth === 0) {
      parts.push(text.slice(from, i).trim());
      from = i + 1;
    }
  }
  parts.push(text.slice(from).trim());
  return parts;
}

/** `{ color, percent }` of one `color-mix()` argument (`var(--fg) 14%`, `black`). */
function mixPart(text: string): { color: string; percent: number | null } {
  const found = /^(.*?)\s+(\d*\.?\d+)%$/.exec(text.trim());
  return found
    ? { color: found[1]!, percent: Number(found[2]) }
    : { color: text.trim(), percent: null };
}

const HEX = /^#([0-9a-f]{3,8})$/i;
const FUNCTIONAL = /^rgba?\(\s*([^)]*)\)$/i;

/**
 * An opaque sRGB color (0..1 channels) from a hex, `rgb()` / `rgba()` (translucent colors are
 * laid over `over`), `black` / `white`, `var(--name)` (read from `env`) or an OKLab / sRGB
 * `color-mix()`; null for anything else.
 */
export function parseCssColor(
  value: string,
  env: ColorEnv,
  over: Rgb | null,
  depth = 0
): Rgb | null {
  const text = value.trim();
  if (depth > 8) return null;
  const word = text.toLowerCase();
  if (word === "black") return [0, 0, 0];
  if (word === "white") return [1, 1, 1];
  const fromVar = /^var\(\s*(--[\w-]+)\s*(?:,[^)]*)?\)$/.exec(text);
  if (fromVar) {
    const target = env.get(fromVar[1]!);
    return target === undefined ? null : parseCssColor(target, env, over, depth + 1);
  }
  const short = HEX.exec(text)?.[1];
  if (short && [3, 4, 6, 8].includes(short.length)) {
    const full = short.length <= 4 ? [...short].map((c) => c + c).join("") : short;
    const channel = (i: number): number => Number.parseInt(full.slice(i * 2, i * 2 + 2), 16) / 255;
    const alpha = full.length === 8 ? channel(3) : 1;
    return lay([channel(0), channel(1), channel(2)], alpha, over);
  }
  const functional = FUNCTIONAL.exec(text)?.[1];
  if (functional !== undefined) {
    const numbers = functional.split(/[\s,/]+/).filter(Boolean);
    const [r, g, b] = numbers
      .slice(0, 3)
      .map((n) => (n.endsWith("%") ? Number.parseFloat(n) * 2.55 : Number(n)) / 255);
    const a =
      numbers[3] === undefined
        ? 1
        : numbers[3].endsWith("%")
          ? Number.parseFloat(numbers[3]) / 100
          : Number(numbers[3]);
    return [r, g, b].every((c) => Number.isFinite(c)) && Number.isFinite(a)
      ? lay([r!, g!, b!], a, over)
      : null;
  }
  const mix = /^color-mix\(\s*in\s+(oklab|srgb)\s*,([\s\S]*)\)$/i.exec(text);
  if (!mix) return null;
  const [first, second, ...rest] = splitArguments(mix[2]!);
  if (!first || !second || rest.length > 0) return null;
  const [a, b] = [mixPart(first), mixPart(second)];
  const weight = b.percent ?? (a.percent === null ? 50 : 100 - a.percent);
  const [from, to] = [
    parseCssColor(a.color, env, over, depth + 1),
    parseCssColor(b.color, env, over, depth + 1)
  ];
  if (!from || !to) return null;
  const t = weight / 100;
  if (mix[1]!.toLowerCase() === "srgb") {
    return mapRgb(from, (c, i) => c * (1 - t) + to[i] * t);
  }
  const [x, y] = [toOklab(from), toOklab(to)];
  return encode(fromOklabLinear(mapRgb(x, (c, i) => c * (1 - t) + y[i] * t)));
}

const lay = (rgb: Rgb, alpha: number, over: Rgb | null): Rgb | null =>
  alpha >= 1 ? rgb : over ? mapRgb(rgb, (c, i) => c * alpha + over[i] * (1 - alpha)) : null;
