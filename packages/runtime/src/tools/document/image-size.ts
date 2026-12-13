/**
 * Pixel size + type of an image from its bytes (PNG, JPEG, GIF, BMP, WebP) —
 * the one reader Office writers use to keep an embedded picture's type and
 * aspect ratio honest. Null when the
 * bytes are not one of these formats.
 */

export type RasterImageType = "png" | "jpg" | "gif" | "bmp" | "webp";

export interface RasterImageInfo {
  type: RasterImageType;
  width: number;
  height: number;
}

function jpegDimensions(bytes: Buffer): { width: number; height: number } | null {
  let i = 2;
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) {
      i++;
      continue;
    }
    const marker = bytes[i + 1]!;
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2;
      continue;
    }
    const length = bytes.readUInt16BE(i + 2);
    // SOF0–SOF15 except DHT (0xC4), JPG (0xC8) and DAC (0xCC).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: bytes.readUInt16BE(i + 5), width: bytes.readUInt16BE(i + 7) };
    }
    i += 2 + length;
  }
  return null;
}

function webpDimensions(bytes: Buffer): { width: number; height: number } | null {
  const chunk = bytes.toString("ascii", 12, 16);
  if (chunk === "VP8 " && bytes.length >= 30) {
    return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
  }
  if (chunk === "VP8L" && bytes.length >= 25) {
    const b = bytes.readUInt32LE(21);
    return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 };
  }
  if (chunk === "VP8X" && bytes.length >= 30) {
    return { width: 1 + bytes.readUIntLE(24, 3), height: 1 + bytes.readUIntLE(27, 3) };
  }
  return null;
}

export function readImageInfo(bytes: Buffer): RasterImageInfo | null {
  if (bytes.length < 16) return null;
  if (bytes.readUInt32BE(0) === 0x89504e47 && bytes.length >= 24) {
    return { type: "png", width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    const size = jpegDimensions(bytes);
    return size ? { type: "jpg", ...size } : null;
  }
  const head = bytes.toString("ascii", 0, 6);
  if (head === "GIF87a" || head === "GIF89a") {
    return { type: "gif", width: bytes.readUInt16LE(6), height: bytes.readUInt16LE(8) };
  }
  if (bytes[0] === 0x42 && bytes[1] === 0x4d && bytes.length >= 26) {
    return { type: "bmp", width: bytes.readInt32LE(18), height: Math.abs(bytes.readInt32LE(22)) };
  }
  if (bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") {
    const size = webpDimensions(bytes);
    return size ? { type: "webp", ...size } : null;
  }
  return null;
}

/**
 * Fit a picture into a box: the requested width/height win (one given → the
 * other follows the aspect ratio), otherwise the natural size capped at
 * `maxWidth` — never distorted.
 */
export function fitImage(
  info: Pick<RasterImageInfo, "width" | "height">,
  requested: { width?: number; height?: number },
  maxWidth: number
): { width: number; height: number } {
  const ratio = info.width > 0 && info.height > 0 ? info.height / info.width : 0.6;
  let width = requested.width ?? (requested.height ? requested.height / ratio : info.width);
  let height = requested.height ?? width * ratio;
  if (requested.width && requested.height)
    return { width: Math.round(width), height: Math.round(height) };
  if (width > maxWidth) {
    width = maxWidth;
    height = width * ratio;
  }
  return { width: Math.round(width), height: Math.round(height) };
}
