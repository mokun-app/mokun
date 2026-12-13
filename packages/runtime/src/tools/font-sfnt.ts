/**
 * Reading and rewriting the tables of an sfnt font file (TrueType / OpenType
 * container): the table directory, the `name` table, the style bits of `OS/2`
 * and `head`, and `fvar`'s axes. Enough to make a font carry the family and
 * style a document names it by (`font-embed-prepare.ts`); outlines are never
 * touched.
 */

export type SfntTables = Map<string, Buffer>;

export type FontFileFormat = "sfnt" | "woff" | "woff2" | "collection";

/** A font file's container, from its first four bytes; null for anything else. */
export function detectFontFormat(bytes: Uint8Array): FontFileFormat | null {
  if (bytes.length < 12) return null;
  const tag = Buffer.from(bytes.subarray(0, 4)).toString("latin1");
  if (tag === "wOF2") return "woff2";
  if (tag === "wOFF") return "woff";
  if (tag === "ttcf") return "collection";
  return tag === "\u0000\u0001\u0000\u0000" || tag === "true" || tag === "OTTO" ? "sfnt" : null;
}

/** The tables of an sfnt file; null when the directory does not fit the file. */
export function parseSfnt(bytes: Buffer): { tables: SfntTables; version: number } | null {
  if (detectFontFormat(bytes) !== "sfnt") return null;
  const count = bytes.readUInt16BE(4);
  if (12 + count * 16 > bytes.length) return null;
  const tables: SfntTables = new Map();
  for (let at = 0; at < count; at += 1) {
    const entry = 12 + at * 16;
    const offset = bytes.readUInt32BE(entry + 8);
    const length = bytes.readUInt32BE(entry + 12);
    if (offset + length > bytes.length) return null;
    tables.set(bytes.toString("latin1", entry, entry + 4), bytes.subarray(offset, offset + length));
  }
  return { tables, version: bytes.readUInt32BE(0) };
}

function checksum(data: Buffer): number {
  let sum = 0;
  const whole = data.length - (data.length % 4);
  for (let at = 0; at < whole; at += 4) sum = (sum + data.readUInt32BE(at)) >>> 0;
  if (whole < data.length) {
    const tail = Buffer.alloc(4);
    data.copy(tail, 0, whole);
    sum = (sum + tail.readUInt32BE(0)) >>> 0;
  }
  return sum;
}

// @provenance external
const CHECKSUM_MAGIC = 0xb1b0afba;
// @provenance external
const HEAD_CHECKSUM_ADJUSTMENT_AT = 8;

/** An sfnt file of `tables`: sorted directory, 4-byte aligned tables, table and whole-font checksums. */
export function writeSfnt(tables: SfntTables, version: number): Buffer {
  const tags = [...tables.keys()].sort();
  const head = tables.get("head");
  if (head && head.length >= HEAD_CHECKSUM_ADJUSTMENT_AT + 4) {
    tables = new Map(tables).set("head", Buffer.from(head));
    tables.get("head")!.writeUInt32BE(0, HEAD_CHECKSUM_ADJUSTMENT_AT);
  }
  let size = 12 + tags.length * 16;
  const placed = tags.map((tag) => {
    const data = tables.get(tag)!;
    const offset = size;
    size += Math.ceil(data.length / 4) * 4;
    return { tag, data, offset };
  });
  const out = Buffer.alloc(size);
  out.writeUInt32BE(version, 0);
  out.writeUInt16BE(tags.length, 4);
  const entrySelector = Math.floor(Math.log2(Math.max(1, tags.length)));
  const searchRange = 2 ** entrySelector * 16;
  out.writeUInt16BE(searchRange, 6);
  out.writeUInt16BE(entrySelector, 8);
  out.writeUInt16BE(tags.length * 16 - searchRange, 10);
  placed.forEach(({ tag, data, offset }, at) => {
    const entry = 12 + at * 16;
    out.write(tag, entry, 4, "latin1");
    out.writeUInt32BE(checksum(data), entry + 4);
    out.writeUInt32BE(offset, entry + 8);
    out.writeUInt32BE(data.length, entry + 12);
    data.copy(out, offset);
  });
  const headAt = placed.find((table) => table.tag === "head")?.offset;
  if (headAt !== undefined) {
    out.writeUInt32BE((CHECKSUM_MAGIC - checksum(out)) >>> 0, headAt + HEAD_CHECKSUM_ADJUSTMENT_AT);
  }
  return out;
}

export interface FontAxis {
  tag: string;
  min: number;
  def: number;
  max: number;
}

/** The variation axes of `fvar` (empty for a static font). */
export function readAxes(tables: SfntTables): FontAxis[] {
  const fvar = tables.get("fvar");
  if (!fvar || fvar.length < 16) return [];
  const first = fvar.readUInt16BE(4);
  const count = fvar.readUInt16BE(8);
  const size = fvar.readUInt16BE(10);
  const axes: FontAxis[] = [];
  for (let at = 0; at < count; at += 1) {
    const entry = first + at * size;
    if (entry + 20 > fvar.length) break;
    axes.push({
      tag: fvar.toString("latin1", entry, entry + 4),
      min: fvar.readInt32BE(entry + 4) / 65536,
      def: fvar.readInt32BE(entry + 8) / 65536,
      max: fvar.readInt32BE(entry + 12) / 65536
    });
  }
  return axes;
}

export interface NameRecord {
  platformID: number;
  encodingID: number;
  languageID: number;
  nameID: number;
  bytes: Buffer;
}

// @provenance external
const WINDOWS_PLATFORM = 3;
const WINDOWS_UNICODE_BMP = 1;
// @provenance external
const ENGLISH_US = 0x409;

function decodeName(record: NameRecord): string {
  if (record.platformID === WINDOWS_PLATFORM || record.platformID === 0) {
    const swapped = Buffer.from(record.bytes);
    swapped.swap16();
    return swapped.toString("utf16le");
  }
  return record.bytes.toString("latin1");
}

export function readNames(tables: SfntTables): NameRecord[] {
  const name = tables.get("name");
  if (!name || name.length < 6) return [];
  const count = name.readUInt16BE(2);
  const storage = name.readUInt16BE(4);
  const records: NameRecord[] = [];
  for (let at = 0; at < count; at += 1) {
    const entry = 6 + at * 12;
    if (entry + 12 > name.length) break;
    const length = name.readUInt16BE(entry + 8);
    const start = storage + name.readUInt16BE(entry + 10);
    if (start + length > name.length) continue;
    records.push({
      platformID: name.readUInt16BE(entry),
      encodingID: name.readUInt16BE(entry + 2),
      languageID: name.readUInt16BE(entry + 4),
      nameID: name.readUInt16BE(entry + 6),
      bytes: name.subarray(start, start + length)
    });
  }
  return records;
}

/** The English (else first) string of a name id. */
export function nameString(records: readonly NameRecord[], nameID: number): string {
  const matching = records.filter((record) => record.nameID === nameID);
  const pick =
    matching.find(
      (record) => record.platformID === WINDOWS_PLATFORM && record.languageID === ENGLISH_US
    ) ?? matching[0];
  return pick ? decodeName(pick) : "";
}

function windowsName(nameID: number, text: string): NameRecord {
  const bytes = Buffer.from(text, "utf16le");
  bytes.swap16();
  return {
    platformID: WINDOWS_PLATFORM,
    encodingID: WINDOWS_UNICODE_BMP,
    languageID: ENGLISH_US,
    nameID,
    bytes
  };
}

/** A format-0 `name` table of the records, in the order the format wants. */
function buildNameTable(records: readonly NameRecord[]): Buffer {
  const sorted = [...records].sort(
    (a, b) =>
      a.platformID - b.platformID ||
      a.encodingID - b.encodingID ||
      a.languageID - b.languageID ||
      a.nameID - b.nameID
  );
  const storage = 6 + sorted.length * 12;
  const strings = Buffer.concat(sorted.map((record) => record.bytes));
  const out = Buffer.alloc(storage + strings.length);
  out.writeUInt16BE(sorted.length, 2);
  out.writeUInt16BE(storage, 4);
  let offset = 0;
  sorted.forEach((record, at) => {
    const entry = 6 + at * 12;
    out.writeUInt16BE(record.platformID, entry);
    out.writeUInt16BE(record.encodingID, entry + 2);
    out.writeUInt16BE(record.languageID, entry + 4);
    out.writeUInt16BE(record.nameID, entry + 6);
    out.writeUInt16BE(record.bytes.length, entry + 8);
    out.writeUInt16BE(offset, entry + 10);
    offset += record.bytes.length;
  });
  strings.copy(out, storage);
  return out;
}

export type FaceStyle = "Regular" | "Bold" | "Italic" | "Bold Italic";

export const faceStyle = (bold: boolean, italic: boolean): FaceStyle =>
  bold ? (italic ? "Bold Italic" : "Bold") : italic ? "Italic" : "Regular";

/** Name ids that describe the face or its typographic grouping: all replaced or dropped. */
const FACE_NAME_IDS = new Set([1, 2, 3, 4, 6, 16, 17, 21, 22, 25]);

const postScriptSafe = (text: string): string => text.replace(/[^A-Za-z0-9]/g, "");

/**
 * Makes the font one RIBBI face of `family`: its name table, `OS/2` weight and
 * selection bits and `head` style bits all say `family` + regular / bold /
 * italic / bold italic, so a document that asks for that family and style finds it
 * whatever the file was called (an instance of a variable font keeps the
 * default instance's names otherwise). Returns a new table set.
 */
export function restyleFace(
  tables: SfntTables,
  face: { family: string; bold: boolean; italic: boolean }
): SfntTables {
  const style = faceStyle(face.bold, face.italic);
  const full = style === "Regular" ? face.family : `${face.family} ${style}`;
  const postScript = `${postScriptSafe(face.family) || "Font"}-${postScriptSafe(style)}`;
  const kept = readNames(tables).filter((record) => !FACE_NAME_IDS.has(record.nameID));
  const next: SfntTables = new Map(tables);
  next.set(
    "name",
    buildNameTable([
      ...kept,
      windowsName(1, face.family),
      windowsName(2, style),
      windowsName(3, `${full};${postScript}`),
      windowsName(4, full),
      windowsName(6, postScript)
    ])
  );
  const os2 = tables.get("OS/2");
  if (os2 && os2.length >= 64) {
    const patched = Buffer.from(os2);
    patched.writeUInt16BE(face.bold ? 700 : 400, 4);
    // fsSelection: bit 0 italic, bit 5 bold, bit 6 regular.
    const selection =
      (patched.readUInt16BE(62) & ~0b1100001) |
      (face.italic ? 1 : 0) |
      (face.bold ? 1 << 5 : 0) |
      (!face.bold && !face.italic ? 1 << 6 : 0);
    patched.writeUInt16BE(selection, 62);
    next.set("OS/2", patched);
  }
  const head = tables.get("head");
  if (head && head.length >= 46) {
    const patched = Buffer.from(head);
    patched.writeUInt16BE(
      (patched.readUInt16BE(44) & ~0b11) | (face.bold ? 1 : 0) | (face.italic ? 2 : 0),
      44
    );
    next.set("head", patched);
  }
  return next;
}

/** The embedding permission bits of `OS/2` (`fsType`); null when the font has no `OS/2`. */
export function readEmbeddingBits(tables: SfntTables): number | null {
  const os2 = tables.get("OS/2");
  return os2 && os2.length >= 10 ? os2.readUInt16BE(8) : null;
}

/** Glyph outlines PowerPoint can embed are TrueType (`glyf`); CFF outlines are not. */
export const hasTrueTypeOutlines = (tables: SfntTables): boolean =>
  tables.has("glyf") && tables.has("loca") && !tables.has("CFF ") && !tables.has("CFF2");

type CodePointLookup = (codePoint: number) => boolean;

function format4Lookup(cmap: Buffer, at: number): CodePointLookup {
  const segments = cmap.readUInt16BE(at + 6) / 2;
  const ends = at + 14;
  const starts = ends + segments * 2 + 2;
  const deltas = starts + segments * 2;
  const offsets = deltas + segments * 2;
  return (codePoint) => {
    if (codePoint > 0xffff) return false;
    for (let segment = 0; segment < segments; segment += 1) {
      if (cmap.readUInt16BE(ends + segment * 2) < codePoint) continue;
      const start = cmap.readUInt16BE(starts + segment * 2);
      if (start > codePoint) return false;
      const delta = cmap.readInt16BE(deltas + segment * 2);
      const offset = cmap.readUInt16BE(offsets + segment * 2);
      if (offset === 0) return ((codePoint + delta) & 0xffff) !== 0;
      const glyphAt = offsets + segment * 2 + offset + (codePoint - start) * 2;
      return glyphAt + 2 <= cmap.length && cmap.readUInt16BE(glyphAt) !== 0;
    }
    return false;
  };
}

function format12Lookup(cmap: Buffer, at: number): CodePointLookup {
  const groups = cmap.readUInt32BE(at + 12);
  return (codePoint) => {
    for (let group = 0; group < groups; group += 1) {
      const entry = at + 16 + group * 12;
      if (entry + 12 > cmap.length) return false;
      const start = cmap.readUInt32BE(entry);
      if (codePoint < start) continue;
      if (codePoint <= cmap.readUInt32BE(entry + 4)) {
        return cmap.readUInt32BE(entry + 8) + (codePoint - start) !== 0;
      }
    }
    return false;
  };
}

/** Whether the font maps a code point to a glyph (Unicode `cmap` subtables of format 4 and 12); null without a readable one. */
export function cmapCovers(tables: SfntTables): CodePointLookup | null {
  const cmap = tables.get("cmap");
  if (!cmap || cmap.length < 4) return null;
  const lookups: CodePointLookup[] = [];
  for (let record = 0; record < cmap.readUInt16BE(2); record += 1) {
    const entry = 4 + record * 8;
    if (entry + 8 > cmap.length) break;
    const platform = cmap.readUInt16BE(entry);
    const encoding = cmap.readUInt16BE(entry + 2);
    const at = cmap.readUInt32BE(entry + 4);
    if (!(platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10)))) continue;
    if (at + 16 > cmap.length) continue;
    const format = cmap.readUInt16BE(at);
    if (format === 4) lookups.push(format4Lookup(cmap, at));
    else if (format === 12) lookups.push(format12Lookup(cmap, at));
  }
  return lookups.length > 0 ? (codePoint) => lookups.some((lookup) => lookup(codePoint)) : null;
}
