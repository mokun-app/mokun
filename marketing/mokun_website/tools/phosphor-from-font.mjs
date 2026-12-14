// Writes Phosphor icons as SVG into assets/icons/ from the Phosphor font the apps already ship
// (apps/tauri-gui/src/ui/theme/fonts/Phosphor.ttf), so the site needs no icon package. The
// codepoints are the ones the app uses (apps/tauri-gui/src/ui/icons/PhosphorGlyph.tsx and
// domain/project-appearance.ts). Then run build-icons.mjs for the sprite.
//   node marketing/mokun_website/tools/phosphor-from-font.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const FONT = join(root, "../../apps/tauri-gui/src/ui/theme/fonts/Phosphor.ttf");

/** Icon name → codepoint in the Phosphor regular font. */
export const GLYPHS = {
  folders: 0xe260,
  brain: 0xe74e,
  "tree-structure": 0xe67c,
  plug: 0xe946,
  "puzzle-piece": 0xe596,
  "file-text": 0xe23a,
  microphone: 0xe326,
  "shield-check": 0xe40c,
  "seal-check": 0xe606,
  "clock-counter-clockwise": 0xe1a0,
  "hard-drives": 0xe2a0,
  gauge: 0xe628,
  globe: 0xe288,
  "check-circle": 0xe184,
  "google-chrome-logo": 0xe976,
  "app-store-logo": 0xe974
};

const font = readFileSync(FONT);
const u16 = (o) => font.readUInt16BE(o);
const i16 = (o) => font.readInt16BE(o);
const u32 = (o) => font.readUInt32BE(o);
const tables = {};
for (let i = 0; i < u16(4); i++) {
  const o = 12 + i * 16;
  tables[font.toString("ascii", o, o + 4)] = u32(o + 8);
}
const unitsPerEm = u16(tables.head + 18);
const longLoca = i16(tables.head + 50) === 1;
const ascent = i16(tables.hhea + 4);

/** codepoint → glyph index through the cmap's format 4 subtable. */
function glyphIndex(code) {
  const cmap = tables.cmap;
  for (let i = 0; i < u16(cmap + 2); i++) {
    const sub = cmap + u32(cmap + 4 + i * 8 + 4);
    if (u16(sub) !== 4) continue;
    const segs = u16(sub + 6) / 2;
    const ends = sub + 14;
    const starts = ends + segs * 2 + 2;
    const deltas = starts + segs * 2;
    const offsets = deltas + segs * 2;
    for (let s = 0; s < segs; s++) {
      if (code > u16(ends + s * 2) || code < u16(starts + s * 2)) continue;
      const ro = u16(offsets + s * 2);
      if (ro === 0) return (code + i16(deltas + s * 2)) & 0xffff;
      const at = offsets + s * 2 + ro + (code - u16(starts + s * 2)) * 2;
      const g = u16(at);
      return g === 0 ? 0 : (g + i16(deltas + s * 2)) & 0xffff;
    }
  }
  return 0;
}

function glyphOffset(index) {
  const loca = tables.loca;
  return longLoca ? u32(loca + index * 4) : u16(loca + index * 2) * 2;
}

/** A simple glyph's contours as an SVG path, y flipped, in font units. */
function glyphPath(index) {
  const start = tables.glyf + glyphOffset(index);
  if (glyphOffset(index + 1) === glyphOffset(index)) return "";
  const contours = i16(start);
  if (contours < 0) throw new Error(`glyph ${index} is composite`);
  const endPts = [];
  for (let c = 0; c < contours; c++) endPts.push(u16(start + 10 + c * 2));
  const count = endPts.at(-1) + 1;
  let p = start + 10 + contours * 2;
  p += 2 + u16(p);
  const flags = [];
  while (flags.length < count) {
    const f = font[p++];
    flags.push(f);
    if (f & 8) for (let r = font[p++]; r > 0; r--) flags.push(f);
  }
  const read = (short, same) => {
    const xs = [];
    let v = 0;
    for (const f of flags) {
      if (f & short) {
        const d = font[p++];
        v += f & same ? d : -d;
      } else if (!(f & same)) {
        v += i16(p);
        p += 2;
      }
      xs.push(v);
    }
    return xs;
  };
  const xs = read(2, 16);
  const ys = read(4, 32);
  const pt = (i) => [xs[i], ascent - ys[i]];
  const on = (i) => (flags[i] & 1) === 1;
  const fmt = ([x, y]) => `${+x.toFixed(2)},${+y.toFixed(2)}`;
  let d = "";
  let first = 0;
  for (const last of endPts) {
    const n = last - first + 1;
    const at = (k) => first + (((k % n) + n) % n);
    // Start on an on-curve point, or the midpoint of two off-curve ones.
    let k0 = 0;
    while (k0 < n && !on(at(k0))) k0++;
    let startPt;
    if (k0 === n) {
      const [a, b] = [pt(at(0)), pt(at(1))];
      startPt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      k0 = 0;
    } else startPt = pt(at(k0));
    d += `M${fmt(startPt)}`;
    let control = null;
    for (let s = 1; s <= n; s++) {
      const i = at(k0 + s);
      const cur = pt(i);
      if (on(i)) {
        d += control ? `Q${fmt(control)} ${fmt(cur)}` : `L${fmt(cur)}`;
        control = null;
      } else if (control) {
        const mid = [(control[0] + cur[0]) / 2, (control[1] + cur[1]) / 2];
        d += `Q${fmt(control)} ${fmt(mid)}`;
        control = cur;
      } else control = cur;
    }
    if (control) d += `Q${fmt(control)} ${fmt(startPt)}`;
    d += "Z";
    first = last + 1;
  }
  return d;
}

for (const [name, code] of Object.entries(GLYPHS)) {
  const index = glyphIndex(code);
  if (!index) throw new Error(`${name}: no glyph for U+${code.toString(16)}`);
  const d = glyphPath(index);
  writeFileSync(
    join(root, "assets/icons", `${name}.svg`),
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${unitsPerEm} ${unitsPerEm}" fill="currentColor"><path d="${d}"/></svg>\n`
  );
}
console.log(`${Object.keys(GLYPHS).length} icons from the Phosphor font (${unitsPerEm} units/em)`);
