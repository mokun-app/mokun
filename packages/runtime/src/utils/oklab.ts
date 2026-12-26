/** Conversion between sRGB and OKLab (Björn Ottosson). */

import { toLinear, type Rgb } from "./srgb-color.js";

/**
 * Linear sRGB to LMS cone response (Ottosson's OKLab).
 * @provenance external
 */
const TO_LMS = [
  [0.4122214708, 0.5363325363, 0.0514459929],
  [0.2119034982, 0.6806995451, 0.1073969566],
  [0.0883024619, 0.2817188376, 0.6299787005]
] as const;
/**
 * Cube-rooted LMS to OKLab (Ottosson's OKLab).
 * @provenance external
 */
const TO_LAB = [
  [0.2104542553, 0.793617785, -0.0040720468],
  [1.9779984951, -2.428592205, 0.4505937099],
  [0.0259040371, 0.7827717662, -0.808675766]
] as const;
/**
 * OKLab back to cube-rooted LMS (Ottosson's OKLab).
 * @provenance external
 */
const FROM_LAB = [
  [1, 0.3963377774, 0.2158037573],
  [1, -0.1055613458, -0.0638541728],
  [1, -0.0894841775, -1.291485548]
] as const;
/**
 * LMS back to linear sRGB (Ottosson's OKLab).
 * @provenance external
 */
const FROM_LMS = [
  [4.0767416621, -3.3077115913, 0.2309699292],
  [-1.2684380046, 2.6097574011, -0.3413193965],
  [-0.0041960863, -0.7034186147, 1.707614701]
] as const;

type Matrix = readonly (readonly [number, number, number])[];
const apply = (m: Matrix, v: Rgb): Rgb => [
  m[0]![0] * v[0] + m[0]![1] * v[1] + m[0]![2] * v[2],
  m[1]![0] * v[0] + m[1]![1] * v[1] + m[1]![2] * v[2],
  m[2]![0] * v[0] + m[2]![1] * v[1] + m[2]![2] * v[2]
];

export function toOklab(rgb: Rgb): Rgb {
  const lms = apply(TO_LMS, [toLinear(rgb[0]), toLinear(rgb[1]), toLinear(rgb[2])]);
  return apply(TO_LAB, [Math.cbrt(lms[0]), Math.cbrt(lms[1]), Math.cbrt(lms[2])]);
}

/** Linear sRGB of an OKLab color, unclamped (outside 0..1 means outside the gamut). */
export function fromOklabLinear(lab: Rgb): Rgb {
  const cube = apply(FROM_LAB, lab);
  return apply(FROM_LMS, [cube[0] ** 3, cube[1] ** 3, cube[2] ** 3]);
}
