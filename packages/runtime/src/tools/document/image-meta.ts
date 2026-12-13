/**
 * Facts about a picture for the folder index: pixel size and the EXIF "date taken" of JPEGs, read from the
 * bytes without a decoder. A photo without text is still findable by name,
 * size and date; captions stay on-demand (vision), never bulk.
 */

import { readImageInfo } from "./image-size.js";

/** EXIF DateTimeOriginal (0x9003) of a JPEG as ISO `YYYY-MM-DDTHH:MM`, or null. */
export function jpegTakenAt(bytes: Buffer): string | null {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let i = 2;
  while (i + 4 < bytes.length) {
    if (bytes[i] !== 0xff) return null;
    const marker = bytes[i + 1]!;
    const length = bytes.readUInt16BE(i + 2);
    if (marker === 0xe1 && bytes.toString("ascii", i + 4, i + 10) === "Exif\0\0") {
      return exifDate(bytes.subarray(i + 10, i + 2 + length));
    }
    if (marker === 0xda) return null; // image data starts: no EXIF before it
    i += 2 + length;
  }
  return null;
}

function exifDate(tiff: Buffer): string | null {
  if (tiff.length < 8) return null;
  const le = tiff.toString("ascii", 0, 2) === "II";
  const u16 = (o: number) => (le ? tiff.readUInt16LE(o) : tiff.readUInt16BE(o));
  const u32 = (o: number) => (le ? tiff.readUInt32LE(o) : tiff.readUInt32BE(o));
  const readIfd = (
    offset: number,
    tag: number
  ): { type: number; count: number; value: number } | null => {
    if (offset + 2 > tiff.length) return null;
    const entries = u16(offset);
    for (let e = 0; e < entries; e++) {
      const at = offset + 2 + e * 12;
      if (at + 12 > tiff.length) return null;
      if (u16(at) === tag) return { type: u16(at + 2), count: u32(at + 4), value: u32(at + 8) };
    }
    return null;
  };
  const ifd0 = u32(4);
  const exifPointer = readIfd(ifd0, 0x8769);
  const original = exifPointer ? readIfd(exifPointer.value, 0x9003) : null;
  const fallback = readIfd(ifd0, 0x0132); // DateTime
  const entry = original ?? fallback;
  if (!entry || entry.type !== 2 || entry.count < 19 || entry.value + 19 > tiff.length) return null;
  const raw = tiff.toString("ascii", entry.value, entry.value + 19); // "YYYY:MM:DD HH:MM:SS"
  const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2})/.exec(raw);
  return m && m[1] !== "0000" ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}` : null;
}

/** One-line header for an image unit: "[image · 4032×3024 · taken <date and time>]". */
export function imageHeader(bytes: Buffer): string {
  const info = readImageInfo(bytes);
  const taken = jpegTakenAt(bytes);
  const parts = [
    "image",
    ...(info ? [`${info.width}×${info.height}`] : []),
    ...(taken ? [`taken ${taken.replace("T", " ")}`] : [])
  ];
  return `[${parts.join(" · ")}]`;
}
