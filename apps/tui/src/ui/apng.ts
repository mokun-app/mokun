/**
 * Splits an animated PNG written by `scripts/png.mjs` into one still PNG per frame, for terminals
 * that show pictures but do not animate them.
 */

import { crc32 } from "node:zlib";

/** Bytes before the first chunk. @provenance external */
const SIGNATURE_BYTES = 8;

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

export function apngFrames(file: Buffer): { frames: Buffer[]; delayMs: number } {
  const header: Buffer[] = [file.subarray(0, SIGNATURE_BYTES)];
  const frames: Buffer[] = [];
  let delayMs = 0;
  for (let at = SIGNATURE_BYTES; at + 12 <= file.length;) {
    const length = file.readUInt32BE(at);
    const type = file.toString("latin1", at + 4, at + 8);
    const data = file.subarray(at + 8, at + 8 + length);
    const whole = file.subarray(at, at + 12 + length);
    if (type === "IHDR" || type === "PLTE" || type === "tRNS") header.push(whole);
    else if (type === "fcTL") delayMs ||= (data.readUInt16BE(20) * 1000) / data.readUInt16BE(22);
    else if (type === "IDAT" || type === "fdAT") {
      // Frame data after the first carries a sequence number in front.
      const pixels = chunk("IDAT", type === "fdAT" ? data.subarray(4) : data);
      frames.push(Buffer.concat([...header, pixels, chunk("IEND", Buffer.alloc(0))]));
    }
    at += 12 + length;
  }
  return { frames, delayMs };
}
