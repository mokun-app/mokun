/**
 * Opaque sRGB colors with channels in 0..1: the transfer curve, 8-bit quantization and the WCAG
 * luminance and contrast measures.
 */

/**
 * Relative luminance weights of linear sRGB.
 * @provenance external
 */
const LUMINANCE = [0.2126, 0.7152, 0.0722] as const;

export type Rgb = readonly [number, number, number];

export const toLinear = (c: number): number =>
  c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
const fromLinear = (c: number): number =>
  c <= 0.0031308 ? c * 12.92 : 1.055 * Math.max(c, 0) ** (1 / 2.4) - 0.055;
export const clamp01 = (c: number): number => Math.min(1, Math.max(0, c));

export const encode = (linear: Rgb): Rgb => [
  fromLinear(clamp01(linear[0])),
  fromLinear(clamp01(linear[1])),
  fromLinear(clamp01(linear[2]))
];

/** WCAG relative luminance of an opaque sRGB color with channels in 0..1. */
export function relativeLuminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map(toLinear) as [number, number, number];
  return LUMINANCE[0] * r + LUMINANCE[1] * g + LUMINANCE[2] * b;
}

/** WCAG contrast ratio of two opaque sRGB colors. */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x) as [
    number,
    number
  ];
  return (hi + 0.05) / (lo + 0.05);
}

export const mapRgb = (rgb: Rgb, fn: (channel: number, index: 0 | 1 | 2) => number): Rgb => [
  fn(rgb[0], 0),
  fn(rgb[1], 1),
  fn(rgb[2], 2)
];
export const quantize = (rgb: Rgb): Rgb => mapRgb(rgb, (c) => Math.round(clamp01(c) * 255) / 255);
export const hex = (rgb: Rgb): string =>
  `#${quantize(rgb)
    .map((c) =>
      Math.round(c * 255)
        .toString(16)
        .padStart(2, "0")
    )
    .join("")}`;
