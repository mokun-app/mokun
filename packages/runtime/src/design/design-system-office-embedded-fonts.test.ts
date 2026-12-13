import { describe, expect, it } from "vitest";

import { OoxmlPackage } from "../tools/office-edit/ooxml-package.js";
import { parseEot } from "../tools/font-eot.js";
import { embeddingInstallable } from "../tools/font-embed-prepare.js";
import { parseSfnt, readEmbeddingBits } from "../tools/font-sfnt.js";
import { readEmbeddedFonts } from "./design-system-office-embedded-fonts.js";
import { buildSlideDeck } from "./fixtures/office/build-slide-deck.js";
import { fntdata, fontDeck, type EmbeddedFamily } from "./fixtures/office/font-deck.js";

async function embedded(...families: EmbeddedFamily[]) {
  return readEmbeddedFonts(
    await OoxmlPackage.open(buildSlideDeck(fontDeck({ embedded: families })))
  );
}

describe("embedded fonts of a package", () => {
  it("writes an installable font as fonts/<family>-<style>.<ext> with its face", async () => {
    const result = await embedded({
      family: "Brand Sans",
      slots: {
        regular: fntdata({ fsType: 0 }),
        bold: fntdata({ fsType: 0, bold: true }),
        italic: fntdata({ fsType: 0 })
      }
    });
    expect(result.warnings).toEqual([]);
    expect(result.skipped).toEqual([]);
    expect([...result.files.keys()]).toEqual([
      "fonts/brand-sans-regular.ttf",
      "fonts/brand-sans-bold.ttf",
      "fonts/brand-sans-italic.ttf"
    ]);
    expect(result.faces).toEqual([
      {
        family: "Brand Sans",
        weight: "400",
        style: "normal",
        file: "fonts/brand-sans-regular.ttf"
      },
      { family: "Brand Sans", weight: "700", style: "normal", file: "fonts/brand-sans-bold.ttf" },
      { family: "Brand Sans", weight: "400", style: "italic", file: "fonts/brand-sans-italic.ttf" }
    ]);
    // The file is the font itself, not the EOT around it.
    const font = result.files.get("fonts/brand-sans-regular.ttf")!;
    expect(parseSfnt(Buffer.from(font))).not.toBeNull();
    expect(readEmbeddingBits(parseSfnt(Buffer.from(font))!.tables)).toBe(0);
  });

  it.each([
    ["restricted", 0x0002],
    ["preview and print", 0x0004],
    ["editable", 0x0008],
    ["bitmap only", 0x0200]
  ])("writes no file for %s embedding and names the family", async (_label, fsType) => {
    const result = await embedded({
      family: "Brand Script",
      slots: { regular: fntdata({ fsType }) }
    });
    expect(result.files.size).toBe(0);
    expect(result.faces).toEqual([]);
    expect(result.skipped).toEqual(["Brand Script"]);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatchObject({
      code: "font_embedding_restricted",
      args: { family: "Brand Script" }
    });
    expect(result.warnings[0]!.text).toContain("Brand Script");
  });

  it("treats installable embedding as the only permission that allows a file", () => {
    // 0x0100 is the no-subsetting flag, not a permission.
    expect([0, 0x0100].map(embeddingInstallable)).toEqual([true, true]);
    expect([0x0002, 0x0004, 0x0008, 0x0200, 0x000c].map(embeddingInstallable)).toEqual([
      false,
      false,
      false,
      false,
      false
    ]);
  });

  it("reads an XOR-masked EOT and a plain font file, and warns about a compressed EOT", async () => {
    const result = await embedded(
      { family: "Masked Sans", slots: { regular: fntdata({ fsType: 0, wrap: "eot-xor" }) } },
      { family: "Plain Sans", slots: { regular: fntdata({ fsType: 0, wrap: "sfnt" }) } },
      { family: "Packed Sans", slots: { regular: fntdata({ fsType: 0, wrap: "eot-compressed" }) } }
    );
    expect([...result.files.keys()]).toEqual([
      "fonts/masked-sans-regular.ttf",
      "fonts/plain-sans-regular.ttf"
    ]);
    expect(Buffer.from(result.files.get("fonts/masked-sans-regular.ttf")!)).toEqual(
      Buffer.from(result.files.get("fonts/plain-sans-regular.ttf")!)
    );
    expect(result.skipped).toEqual(["Packed Sans"]);
    expect(result.warnings.map((warning) => warning.code)).toEqual(["font_embedding_unsupported"]);
    expect(result.warnings[0]!.args).toEqual({ family: "Packed Sans" });
  });

  it("warns once for a family that is partly refused and keeps the slots it may install", async () => {
    const result = await embedded({
      family: "Mixed Sans",
      slots: { regular: fntdata({ fsType: 0 }), bold: fntdata({ fsType: 0x0002, bold: true }) }
    });
    expect([...result.files.keys()]).toEqual(["fonts/mixed-sans-regular.ttf"]);
    expect(result.skipped).toEqual(["Mixed Sans"]);
    expect(result.warnings).toHaveLength(1);
  });

  it("finds nothing in a package without embedded fonts, and refuses bytes that are no font", async () => {
    expect((await embedded()).files.size).toBe(0);
    const garbage = await embedded({
      family: "Not A Font",
      slots: { regular: new TextEncoder().encode("<html>not a font</html>") }
    });
    expect(garbage.faces).toEqual([]);
    expect(garbage.warnings.map((warning) => warning.code)).toEqual(["font_embedding_unsupported"]);
  });
});

describe("parseEot", () => {
  it("returns the font data, unmasked, and refuses compression and bad headers", () => {
    const plain = fntdata({ fsType: 0, wrap: "sfnt" });
    for (const wrap of ["eot", "eot-xor"] as const) {
      const parsed = parseEot(Buffer.from(fntdata({ fsType: 0, wrap })));
      expect("font" in parsed && Buffer.from(parsed.font).equals(Buffer.from(plain))).toBe(true);
    }
    expect(parseEot(Buffer.from(fntdata({ fsType: 0, wrap: "eot-compressed" })))).toEqual({
      refused: "compressed"
    });
    expect(parseEot(Buffer.alloc(200))).toEqual({ refused: "format" });
    expect(parseEot(Buffer.alloc(10))).toEqual({ refused: "format" });
  });
});
