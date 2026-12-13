/**
 * An sfnt font as Embedded OpenType, the container of a PowerPoint
 * `ppt/fonts/*.fntdata` part (W3C member submission "Embedded OpenType (EOT)
 * File Format", version 0x00020001): a little-endian header of the face's
 * identity (PANOSE, weight, `fsType`, Unicode and code page ranges, names)
 * followed by the TrueType data, here neither compressed nor XOR-masked.
 * `parseEot` is the inverse for a `.fntdata` a deck carries.
 */

import { nameString, readNames, type NameRecord, type SfntTables } from "./font-sfnt.js";

// @provenance external
const EOT_VERSION = 0x00020001;
// @provenance external
const EOT_MAGIC = 0x504c;
const DEFAULT_CHARSET = 1;
// @provenance external
const EOT_FLAG_COMPRESSED = 0x4;
// @provenance external
const EOT_FLAG_XOR_MASKED = 0x10000000;
// @provenance external
const EOT_XOR_BYTE = 0x50;
// @provenance external
const EOT_FIXED_HEADER = 82;
// @provenance external
const OS2_PANOSE_AT = 32;
// @provenance external
const OS2_UNICODE_RANGE_AT = 42;
// @provenance external
const OS2_CODE_PAGE_RANGE_AT = 78;
// @provenance external
const OS2_CODE_PAGE_MIN_LENGTH = 86;
// @provenance external
const HEAD_CHECKSUM_ADJUSTMENT_AT = 8;

function utf16Field(text: string): Buffer {
  return Buffer.from(text, "utf16le");
}

/** One name field: padding, byte size, UTF-16LE text. */
function nameField(text: string): Buffer {
  const data = utf16Field(text);
  const out = Buffer.alloc(4 + data.length);
  out.writeUInt16LE(data.length, 2);
  data.copy(out, 4);
  return out;
}

/** The EOT of a font file (`font`, whose parsed tables are `tables`); null when it lacks `OS/2` or `head`. */
export function buildEot(font: Buffer, tables: SfntTables): Buffer | null {
  const os2 = tables.get("OS/2");
  const head = tables.get("head");
  if (!os2 || os2.length < OS2_UNICODE_RANGE_AT + 16 || !head || head.length < 46) return null;
  const names: readonly NameRecord[] = readNames(tables);
  const fixed = Buffer.alloc(80);
  fixed.writeUInt32LE(font.length, 4);
  fixed.writeUInt32LE(EOT_VERSION, 8);
  // Flags (12) stay 0: no subset, no MTX compression, no XOR mask.
  os2.copy(fixed, 16, OS2_PANOSE_AT, OS2_PANOSE_AT + 10);
  fixed.writeUInt8(DEFAULT_CHARSET, 26);
  const italic = (os2.readUInt16BE(62) & 1) !== 0 || (head.readUInt16BE(44) & 2) !== 0;
  fixed.writeUInt8(italic ? 1 : 0, 27);
  fixed.writeUInt32LE(os2.readUInt16BE(4), 28);
  fixed.writeUInt16LE(os2.readUInt16BE(8), 32);
  fixed.writeUInt16LE(EOT_MAGIC, 34);
  for (let at = 0; at < 4; at += 1) {
    fixed.writeUInt32LE(os2.readUInt32BE(OS2_UNICODE_RANGE_AT + at * 4), 36 + at * 4);
  }
  if (os2.length >= OS2_CODE_PAGE_MIN_LENGTH) {
    for (let at = 0; at < 2; at += 1) {
      fixed.writeUInt32LE(os2.readUInt32BE(OS2_CODE_PAGE_RANGE_AT + at * 4), 52 + at * 4);
    }
  }
  fixed.writeUInt32LE(head.readUInt32BE(HEAD_CHECKSUM_ADJUSTMENT_AT), 60);
  // Reserved1-4 (64..79) stay 0.
  const header = Buffer.concat([
    fixed,
    nameField(nameString(names, 1)),
    nameField(nameString(names, 2)),
    nameField(nameString(names, 5)),
    nameField(nameString(names, 4)),
    nameField(""),
    font
  ]);
  header.writeUInt32LE(header.length, 0);
  return header;
}

/**
 * The font data of an Embedded OpenType file (a PowerPoint `.fntdata`): the
 * data sits at the end, after the name fields, and may be XOR-masked with 0x50.
 * MicroType Express compression is not decoded: `compressed`; anything that is
 * not a well-formed EOT is `format`.
 */
export function parseEot(eot: Buffer): { font: Buffer } | { refused: "compressed" | "format" } {
  if (eot.length < EOT_FIXED_HEADER || eot.readUInt16LE(34) !== EOT_MAGIC) {
    return { refused: "format" };
  }
  const size = eot.readUInt32LE(0);
  const dataSize = eot.readUInt32LE(4);
  const flags = eot.readUInt32LE(12);
  if (size > eot.length || dataSize > size - EOT_FIXED_HEADER) return { refused: "format" };
  if (flags & EOT_FLAG_COMPRESSED) return { refused: "compressed" };
  const data = Buffer.from(eot.subarray(size - dataSize, size));
  if (flags & EOT_FLAG_XOR_MASKED)
    for (let at = 0; at < data.length; at += 1) data[at]! ^= EOT_XOR_BYTE;
  return { font: data };
}
