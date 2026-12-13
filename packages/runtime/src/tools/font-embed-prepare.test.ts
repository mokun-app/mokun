import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { buildEot } from "./font-eot.js";
import { embeddingForbidden, prepareEmbeddedFont } from "./font-embed-prepare.js";
import { nameString, parseSfnt, readAxes, readNames, restyleFace, writeSfnt } from "./font-sfnt.js";

const require = createRequire(import.meta.url);
const read = (file: string): Buffer => readFileSync(file);
/** Open-licence fonts that already ship in the repo's dependencies and apps. */
const ROBOTO = path.join(path.dirname(require.resolve("fontverter/package.json")), "testdata");
const LIBERATION = path.join(
  path.dirname(require.resolve("pdfjs-dist/package.json")),
  "standard_fonts"
);
const THEME_FONTS = new URL("../../../../apps/tauri-gui/src/ui/theme/fonts/", import.meta.url)
  .pathname;

/** What an EOT file says, read back the way a consumer would. */
function readEot(eot: Buffer) {
  const size = eot.readUInt32LE(0);
  const dataSize = eot.readUInt32LE(4);
  const names: string[] = [];
  let at = 82;
  for (let field = 0; field < 4; field += 1) {
    const length = eot.readUInt16LE(at);
    names.push(eot.toString("utf16le", at + 2, at + 2 + length));
    at += 4 + length;
  }
  return {
    size,
    version: eot.readUInt32LE(8),
    flags: eot.readUInt32LE(12),
    italic: eot.readUInt8(27),
    weight: eot.readUInt32LE(28),
    fsType: eot.readUInt16LE(32),
    magic: eot.readUInt16LE(34),
    names,
    data: eot.subarray(size - dataSize)
  };
}

const request = (bytes: Buffer, over: Partial<Parameters<typeof prepareEmbeddedFont>[0]> = {}) => ({
  bytes,
  family: "Brand Sans",
  bold: false,
  italic: false,
  weight: 400,
  ...over
});

describe("prepareEmbeddedFont", () => {
  it("wraps a woff2 as an uncompressed EOT named after the document's family", async () => {
    const prepared = await prepareEmbeddedFont(
      request(read(path.join(ROBOTO, "Roboto-400.woff2")))
    );
    expect("eot" in prepared).toBe(true);
    const eot = readEot((prepared as { eot: Buffer }).eot);
    expect(eot).toMatchObject({
      version: 0x00020001,
      flags: 0,
      magic: 0x504c,
      weight: 400,
      italic: 0
    });
    expect(eot.size).toBe((prepared as { eot: Buffer }).eot.length);
    expect(eot.names.slice(0, 2)).toEqual(["Brand Sans", "Regular"]);
    const font = parseSfnt(eot.data)!;
    expect(nameString(readNames(font.tables), 1)).toBe("Brand Sans");
    expect(font.tables.has("glyf")).toBe(true);
  });

  it("marks a bold italic slot in the names, the weight and the style bits", async () => {
    const prepared = await prepareEmbeddedFont(
      request(read(path.join(ROBOTO, "Roboto-400.ttf")), { bold: true, italic: true, weight: 700 })
    );
    const eot = readEot((prepared as { eot: Buffer }).eot);
    expect(eot).toMatchObject({ weight: 700, italic: 1 });
    expect(eot.names.slice(0, 2)).toEqual(["Brand Sans", "Bold Italic"]);
    const tables = parseSfnt(eot.data)!.tables;
    expect(tables.get("OS/2")!.readUInt16BE(62) & 0b100001).toBe(0b100001);
    expect(tables.get("head")!.readUInt16BE(44) & 0b11).toBe(0b11);
  });

  it("pins a variable font to the weight of its slot, so the file is static", async () => {
    const variable = read(path.join(THEME_FONTS, "GeistVariable.woff2"));
    const light = await prepareEmbeddedFont(request(variable, { weight: 300 }));
    const heavy = await prepareEmbeddedFont(request(variable, { bold: true, weight: 800 }));
    const [lightFont, heavyFont] = [light, heavy].map(
      (result) => parseSfnt(readEot((result as { eot: Buffer }).eot).data)!.tables
    );
    for (const tables of [lightFont!, heavyFont!]) {
      expect(readAxes(tables)).toEqual([]);
      expect(tables.has("gvar")).toBe(false);
    }
    expect(heavyFont!.get("OS/2")!.readUInt16BE(4)).toBe(700);
    // heavier outlines and advances: the instances differ
    expect(heavyFont!.get("glyf")!.equals(lightFont!.get("glyf")!)).toBe(false);
    expect(heavyFont!.get("hmtx")!.equals(lightFont!.get("hmtx")!)).toBe(false);
  });

  it("refuses CFF outlines, which PowerPoint does not embed", async () => {
    const otf = read(path.join(THEME_FONTS, "texgyrepagella-regular.otf"));
    expect(await prepareEmbeddedFont(request(otf))).toEqual({ refused: "format" });
  });

  it("refuses bytes that are not a font", async () => {
    expect(await prepareEmbeddedFont(request(Buffer.from("<html>not a font</html>")))).toEqual({
      refused: "format"
    });
  });

  it("honours the embedding permission bits of the font", async () => {
    const source = read(path.join(LIBERATION, "LiberationSans-Regular.ttf"));
    const withFsType = (fsType: number): Buffer => {
      const parsed = parseSfnt(source)!;
      const os2 = Buffer.from(parsed.tables.get("OS/2")!);
      os2.writeUInt16BE(fsType, 8);
      return writeSfnt(new Map(parsed.tables).set("OS/2", os2), parsed.version);
    };
    expect(await prepareEmbeddedFont(request(withFsType(0x0002)))).toEqual({ refused: "license" });
    expect(await prepareEmbeddedFont(request(withFsType(0x0200)))).toEqual({ refused: "license" });
    for (const allowed of [0x0000, 0x0004, 0x0008, 0x0104]) {
      expect(
        await prepareEmbeddedFont(request(withFsType(allowed))),
        String(allowed)
      ).toHaveProperty("eot");
    }
  });
});

describe("embeddingForbidden", () => {
  it("forbids restricted-licence and bitmap-only fonts, not preview-and-print or editable ones", () => {
    expect([0x0002, 0x0200, 0x0202].map(embeddingForbidden)).toEqual([true, true, true]);
    expect([0, 4, 8, 0x0100, 0x000a].map(embeddingForbidden)).toEqual([
      false,
      false,
      false,
      false,
      false
    ]);
  });
});

describe("sfnt and EOT writers", () => {
  const source = read(path.join(LIBERATION, "LiberationSans-Bold.ttf"));

  it("round-trips the tables and keeps the whole-font checksum valid", () => {
    const parsed = parseSfnt(source)!;
    const rewritten = writeSfnt(parsed.tables, parsed.version);
    const again = parseSfnt(rewritten)!;
    expect([...again.tables.keys()].sort()).toEqual([...parsed.tables.keys()].sort());
    expect(again.tables.get("glyf")!.equals(parsed.tables.get("glyf")!)).toBe(true);
    let sum = 0;
    for (let at = 0; at < rewritten.length; at += 4) sum = (sum + rewritten.readUInt32BE(at)) >>> 0;
    expect(sum).toBe(0xb1b0afba);
  });

  it("replaces the face names and drops typographic family names", () => {
    const parsed = parseSfnt(source)!;
    const restyled = restyleFace(parsed.tables, { family: "Ünï Sans", bold: false, italic: true });
    const names = readNames(restyled);
    expect(nameString(names, 1)).toBe("Ünï Sans");
    expect(nameString(names, 2)).toBe("Italic");
    expect(nameString(names, 4)).toBe("Ünï Sans Italic");
    expect(nameString(names, 6)).toBe("nSans-Italic");
    expect(names.some((record) => record.nameID === 16 || record.nameID === 17)).toBe(false);
    // the licence text survives
    expect(nameString(names, 0)).toBe(nameString(readNames(parsed.tables), 0));
  });

  it("builds an EOT whose header mirrors the font and whose data is the font", () => {
    const parsed = parseSfnt(source)!;
    const eot = buildEot(source, parsed.tables)!;
    const read = readEot(eot);
    expect(read.data.equals(source)).toBe(true);
    expect(read.weight).toBe(parsed.tables.get("OS/2")!.readUInt16BE(4));
    expect(read.names[0]).toBe(nameString(readNames(parsed.tables), 1));
  });
});
