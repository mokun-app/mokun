#!/usr/bin/env node
/**
 * Renders the tray glyph masters (`apps/tauri-gui/src-tauri/icons/tray/*.svg`)
 * into the committed rasters the Tauri tray module embeds, so no SVG renderer
 * is needed at build time:
 *   - `mokun-tray[-attention]-<black|white>-<16|20|24|32|48>[@2x].png`
 *   - `mokun-tray[-attention]-<black|white>.ico` (16/20/24/32, PNG frames)
 *   - `hicolor/scalable/status/mokun-tray[-attention]-symbolic.svg` for
 *     StatusNotifierItem theme lookup on Linux.
 * Run: `node scripts/build-tray-icons.mjs`. Output is deterministic.
 */
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dir = path.join(root, "apps/tauri-gui/src-tauri/icons/tray");
const PNG_SIZES = [16, 20, 24, 32, 48];
const ICO_SIZES = [16, 20, 24, 32];
const VARIANTS = [
  { glyph: "mokun-tray", master: "mokun-tray-symbolic.svg" },
  { glyph: "mokun-tray-attention", master: "mokun-tray-attention-symbolic.svg" }
];
const TONES = { black: "#000", white: "#fff" };

function toneSvg(svg, tone) {
  return svg.replaceAll("#000", TONES[tone]);
}

async function render(svg, size) {
  // High density first so thin strokes are anti-aliased, then an exact resize.
  return sharp(Buffer.from(svg), { density: (72 * size * 4) / 32 })
    .resize(size, size)
    .png({ compressionLevel: 9 })
    .toBuffer();
}

/** ICO container whose frames are PNG (supported since Windows Vista). */
function buildIco(frames) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(frames.length, 4);
  let offset = 6 + 16 * frames.length;
  const entries = frames.map(({ size, png }) => {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size, 0);
    entry.writeUInt8(size, 1);
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += png.length;
    return entry;
  });
  return Buffer.concat([header, ...entries, ...frames.map((frame) => frame.png)]);
}

for (const { glyph, master } of VARIANTS) {
  const source = await readFile(path.join(dir, master), "utf8");
  for (const tone of Object.keys(TONES)) {
    const svg = toneSvg(source, tone);
    for (const size of PNG_SIZES) {
      await writeFile(path.join(dir, `${glyph}-${tone}-${size}.png`), await render(svg, size));
      await writeFile(
        path.join(dir, `${glyph}-${tone}-${size}@2x.png`),
        await render(svg, size * 2)
      );
    }
    const frames = [];
    for (const size of ICO_SIZES) frames.push({ size, png: await render(svg, size) });
    await writeFile(path.join(dir, `${glyph}-${tone}.ico`), buildIco(frames));
  }
  const themeDir = path.join(dir, "hicolor/scalable/status");
  await mkdir(themeDir, { recursive: true });
  await copyFile(path.join(dir, master), path.join(themeDir, master));
}
