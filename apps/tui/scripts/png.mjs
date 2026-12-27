/** Palette APNG writer: the frames are flat vector art, so 8 bits per pixel keep them small. */
import { crc32, deflateSync } from "node:zlib";

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

function words(...values) {
  const out = Buffer.alloc(values.length * 4);
  values.forEach((value, index) => out.writeUInt32BE(value, index * 4));
  return out;
}

/** Colours are kept to 5 bits per channel and 4 of alpha, then the most used 256 win. */
function paletteOf(frames) {
  const counts = new Map();
  const keys = frames.map((rgba) => {
    const out = new Array(rgba.length / 4);
    for (let i = 0; i < out.length; i += 1) {
      const [r, g, b, a] = rgba.subarray(i * 4, i * 4 + 4);
      const key = a < 8 ? 0 : (((r >> 3) << 14) | ((g >> 3) << 9) | ((b >> 3) << 4) | (a >> 4)) + 1;
      out[i] = key;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return out;
  });
  const colour = (key) => {
    if (key === 0) return [0, 0, 0, 0];
    const v = key - 1;
    const wide = (x) => (x << 3) | (x >> 2);
    return [wide((v >> 14) & 31), wide((v >> 9) & 31), wide((v >> 4) & 31), (v & 15) * 17];
  };
  const used = [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a));
  const chosen = [0, ...used.filter((key) => key !== 0).slice(0, 255)];
  const index = new Map(chosen.map((key, at) => [key, at]));
  const near = (key) => {
    const known = index.get(key);
    if (known !== undefined) return known;
    const want = colour(key);
    let best = 0;
    let distance = Infinity;
    chosen.forEach((other, at) => {
      const have = colour(other);
      const d = want.reduce((sum, value, c) => sum + (value - have[c]) ** 2, 0);
      if (d < distance) [best, distance] = [at, d];
    });
    index.set(key, best);
    return best;
  };
  return { colours: chosen.map(colour), pixels: keys.map((frame) => Buffer.from(frame.map(near))) };
}

export function encodeApng(frames, size, delayMs) {
  const { colours, pixels } = paletteOf(frames);
  const parts = [
    SIGNATURE,
    chunk("IHDR", Buffer.concat([words(size, size), Buffer.from([8, 3, 0, 0, 0])])),
    chunk("PLTE", Buffer.from(colours.flatMap(([r, g, b]) => [r, g, b]))),
    chunk("tRNS", Buffer.from(colours.map((c) => c[3]))),
    chunk("acTL", words(frames.length, 0))
  ];
  let sequence = 0;
  pixels.forEach((indexed, at) => {
    const rows = Buffer.alloc((size + 1) * size);
    for (let y = 0; y < size; y += 1)
      indexed.copy(rows, y * (size + 1) + 1, y * size, (y + 1) * size);
    const data = deflateSync(rows, { level: 9 });
    const control = Buffer.concat([words(sequence++, size, size, 0, 0), Buffer.alloc(6)]);
    control.writeUInt16BE(delayMs, 20);
    control.writeUInt16BE(1000, 22);
    control[24] = 1; // clear before the next frame: frames are whole pictures with transparency
    parts.push(chunk("fcTL", control));
    parts.push(
      at === 0 ? chunk("IDAT", data) : chunk("fdAT", Buffer.concat([words(sequence++), data]))
    );
  });
  parts.push(chunk("IEND", Buffer.alloc(0)));
  return Buffer.concat(parts);
}
