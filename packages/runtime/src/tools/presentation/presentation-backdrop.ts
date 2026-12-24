/**
 * Soft "aurora" glow backdrops as a deterministic PNG. pptxgenjs has no
 * gradient fills, and translucent shapes render differently per viewer, so
 * the glow is baked into one image that the slide master carries (stored once
 * per deck, not per slide). Rendered small and dithered: viewers upscale a
 * smooth field without visible banding, and the file stays light.
 */

import { deflateSync } from "node:zlib";

import type { HexColor } from "./presentation-generator-types.js";

export interface GlowSpot {
  color: HexColor;
  /** Center, as a fraction of width / height (may lie outside 0..1). */
  x: number;
  y: number;
  /** Radius as a fraction of the width. */
  radius: number;
  /** Peak opacity 0..1. */
  strength: number;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Buffer): number {
  let c = 0xffffffff;
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function encodePng(width: number, height: number, rgb: Uint8Array): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // truecolor RGB
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (stride + 1);
    raw[row] = 2; // "Up" filter — smooth vertical fields compress well
    for (let i = 0; i < stride; i++) {
      const above = y > 0 ? rgb[(y - 1) * stride + i]! : 0;
      raw[row + 1 + i] = (rgb[y * stride + i]! - above) & 0xff;
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0))
  ]);
}

const BAYER_4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** Render `spots` over a solid `base` into a 16:9 PNG (data URI for pptxgenjs). */
export function renderGlowBackdrop(
  base: HexColor,
  spots: GlowSpot[],
  width = 640,
  height = 360
): string {
  const parse = (hex: HexColor) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const baseRgb = parse(base);
  const prepared = spots.map((spot) => ({ ...spot, rgb: parse(spot.color) }));
  const rgb = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let r = baseRgb[0]!;
      let g = baseRgb[1]!;
      let b = baseRgb[2]!;
      for (const spot of prepared) {
        const dx = x / width - spot.x;
        const dy = (y / height - spot.y) * (height / width);
        const d = Math.sqrt(dx * dx + dy * dy) / spot.radius;
        // Gaussian falloff reads as light, not as a disc.
        const a = spot.strength * Math.exp(-2.6 * d * d);
        r += (spot.rgb[0]! - r) * a;
        g += (spot.rgb[1]! - g) * a;
        b += (spot.rgb[2]! - b) * a;
      }
      const dither = (BAYER_4[(y % 4) * 4 + (x % 4)]! / 16 - 0.5) * 1.2;
      const o = (y * width + x) * 3;
      rgb[o] = Math.max(0, Math.min(255, Math.round(r + dither)));
      rgb[o + 1] = Math.max(0, Math.min(255, Math.round(g + dither)));
      rgb[o + 2] = Math.max(0, Math.min(255, Math.round(b + dither)));
    }
  }
  return `image/png;base64,${encodePng(width, height, rgb).toString("base64")}`;
}

/**
 * The midnight deck's aurora: accent light from the top-right, secondary from
 * the bottom-left, a blended mid-tone between. Hero slides glow stronger.
 */
export function auroraSpots(
  theme: { accent: HexColor; accentSecondary: HexColor },
  hero: boolean
): GlowSpot[] {
  const k = hero ? 1 : 0.55;
  return [
    { color: theme.accent, x: 0.92, y: -0.05, radius: hero ? 0.62 : 0.5, strength: 0.55 * k },
    {
      color: theme.accentSecondary,
      x: 0.04,
      y: 1.08,
      radius: hero ? 0.48 : 0.36,
      strength: 0.32 * k
    },
    ...(hero ? [{ color: theme.accent, x: 0.55, y: 0.95, radius: 0.32, strength: 0.16 }] : [])
  ];
}
