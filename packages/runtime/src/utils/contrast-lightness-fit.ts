/** The smallest OKLCH lightness move that makes a text color reach a contrast bar on its grounds. */

import { fromOklabLinear, toOklab } from "./oklab.js";
import { contrastRatio, encode, quantize, relativeLuminance, type Rgb } from "./srgb-color.js";

/**
 * Bisection steps over the OKLCH lightness axis: 2^-20 of the range, far below one 8-bit step.
 * @provenance design
 */
const SEARCH_STEPS = 20;

/** The color at OKLCH lightness `l` with the hue and (as far as sRGB holds it) the chroma given. */
function atLightness(l: number, chroma: number, hue: number): Rgb {
  const at = (c: number): Rgb => fromOklabLinear([l, c * Math.cos(hue), c * Math.sin(hue)]);
  const inGamut = (rgb: Rgb): boolean => rgb.every((c) => c >= -1e-6 && c <= 1 + 1e-6);
  if (inGamut(at(chroma))) return encode(at(chroma));
  let [lo, hi] = [0, chroma];
  for (let i = 0; i < SEARCH_STEPS; i++) {
    const mid = (lo + hi) / 2;
    if (inGamut(at(mid))) lo = mid;
    else hi = mid;
  }
  return encode(at(lo));
}

/**
 * The text color nearest in lightness to `text` that reaches `bar` on every ground, moving away
 * from the grounds first and the other way only when that cannot; null when none does.
 */
export function lightnessFit(text: Rgb, grounds: Rgb[], bar: number): Rgb | null {
  const [l, a, b] = toOklab(text);
  const chroma = Math.hypot(a, b);
  const hue = Math.atan2(b, a);
  const passes = (rgb: Rgb): boolean =>
    grounds.every((g) => contrastRatio(quantize(rgb), g) >= bar);
  const lighter =
    relativeLuminance(text) >=
    grounds.reduce((sum, g) => sum + relativeLuminance(g), 0) / grounds.length;
  for (const target of lighter ? [1, 0] : [0, 1]) {
    if (!passes(atLightness(target, chroma, hue))) continue;
    let [near, far] = [l, target];
    for (let i = 0; i < SEARCH_STEPS; i++) {
      const mid = (near + far) / 2;
      if (passes(atLightness(mid, chroma, hue))) far = mid;
      else near = mid;
    }
    return quantize(atLightness(far, chroma, hue));
  }
  return null;
}
