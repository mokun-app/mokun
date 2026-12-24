import { createRequire } from "node:module";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { strFromU8, unzipSync } from "fflate";
import subsetFont from "subset-font";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { exportHtmlArtifact, exportNote } from "./artifact-export.js";
import { buildEditableDeck, exportEditableDeck } from "./artifact-export-pptx-editable.js";
import { embedFontsInPptx, missingFontFamilies } from "./artifact-export-pptx-fonts.js";
import { withArtifactPage } from "../browser-verify/artifact-page.js";
import { resetRenderNetworkState } from "../browser-verify/render-network.js";
import { disposeAllWarmBrowsers } from "../browser-verify/warm-session.js";
import { collectDeckFonts } from "../deck/deck-font-collect.js";
import type { DeckSlideText, DeckTextRun } from "../deck/deck-slide-text-script.js";
import { cmapCovers, nameString, parseSfnt, readNames, writeSfnt } from "../font-sfnt.js";

const require = createRequire(import.meta.url);

function chromiumAvailable(): boolean {
  try {
    const { chromium } = require("playwright") as typeof import("playwright");
    return existsSync(chromium.executablePath());
  } catch {
    return false;
  }
}

afterAll(async () => {
  await disposeAllWarmBrowsers();
});
afterEach(() => {
  vi.unstubAllGlobals();
  resetRenderNetworkState();
});

const FONT_DIR = path.join(path.dirname(require.resolve("fontverter/package.json")), "testdata");
const WOFF2 = path.join(FONT_DIR, "Roboto-400.woff2");
const LIBERATION = path.join(
  path.dirname(require.resolve("pdfjs-dist/package.json")),
  "standard_fonts",
  "LiberationSans-Regular.ttf"
);
const TTF = path.join(FONT_DIR, "Roboto-400.ttf");

const STAGE = readFileSync(
  new URL("../../../design-pack/parts/deck-stage.html", import.meta.url),
  "utf8"
);
const STAGE_STYLE = /<style data-deck-stage>[\s\S]*?<\/style>/.exec(STAGE)![0];
const STAGE_SCRIPT = /<script data-deck-stage>[\s\S]*?<\/script>/.exec(STAGE)![0];

/** A deck whose text is set in "Brand Sans", declared by `fontFaces` CSS. */
const brandDeck = (fontFaces: string, head = ""): string => `<!doctype html><html><head>${head}
${STAGE_STYLE}<style>${fontFaces}
body { margin: 0; font-family: "Brand Sans", sans-serif; }
[data-slide] { background: #fdf6e3; color: #073642; }
h1 { position: absolute; left: 160px; top: 120px; margin: 0; font: 700 72px/1.1 "Brand Sans"; }
p { position: absolute; left: 160px; top: 320px; width: 1000px; margin: 0;
    font: 400 36px/1.4 "Brand Sans"; }
</style></head><body><div data-deck><section data-slide>
<h1>Harbor update</h1><p>Shipments grew while delays fell.</p></section></div>${STAGE_SCRIPT}</body></html>`;

const TWO_FACES = `
@font-face { font-family: "Brand Sans"; src: url(brand.woff2) format("woff2"); font-weight: 400; }
@font-face { font-family: "Brand Sans"; src: url(brand.woff2) format("woff2"); font-weight: 700; }`;

/** A copy of the Roboto file that forbids embedding (OS/2 fsType: restricted licence). */
function restrictedCopy(to: string): void {
  const parsed = parseSfnt(readFileSync(TTF))!;
  const os2 = Buffer.from(parsed.tables.get("OS/2")!);
  os2.writeUInt16BE(0x0002, 8);
  writeFileSync(to, writeSfnt(new Map(parsed.tables).set("OS/2", os2), parsed.version));
}

const eotFont = (files: Record<string, Uint8Array>, name: string) => {
  const eot = Buffer.from(files[name]!);
  return parseSfnt(eot.subarray(eot.readUInt32LE(0) - eot.readUInt32LE(4)))!;
};

const run = (text: string, over: Partial<DeckTextRun> = {}): DeckTextRun => ({
  text,
  font: "Brand Sans",
  sizePx: 32,
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  color: "000000",
  alpha: 1,
  spacingPx: 0,
  ...over
});

const slideWith = (...runs: DeckTextRun[]): DeckSlideText => ({
  width: 1920,
  height: 1080,
  boxes: [
    {
      x: 0,
      y: 0,
      w: 400,
      h: 60,
      wrap: true,
      rtl: false,
      indentPx: 0,
      paragraphs: [{ runs, align: "left", lineHeightPx: 40, spaceBeforePx: 0, level: 0 }]
    }
  ]
});

describe("embedFontsInPptx", () => {
  it("adds the parts, relationships, content type and font list in schema position", async () => {
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64"
    );
    const eot = (tag: string) => Buffer.from(`EOT-${tag}`);
    const body = await buildEditableDeck([{ image: png, text: null, notes: "" }], "fonts", [
      { family: 'Brand "Sans" <1>', bold: false, italic: false, eot: eot("r") },
      { family: "Brand Sans", bold: true, italic: false, eot: eot("b") },
      { family: "Other", bold: true, italic: true, eot: eot("bi") }
    ]);
    const files = unzipSync(new Uint8Array(body));
    const text = (name: string) => strFromU8(files[name]!);
    expect(
      [1, 2, 3].map((n) => Buffer.from(files[`ppt/fonts/font${n}.fntdata`]!).toString())
    ).toEqual(["EOT-r", "EOT-b", "EOT-bi"]);
    expect(text("[Content_Types].xml")).toContain(
      '<Default Extension="fntdata" ContentType="application/x-fontdata"/>'
    );
    const rels = text("ppt/_rels/presentation.xml.rels");
    expect(rels.match(/relationships\/font" Target="fonts\/font\d\.fntdata"/g)).toHaveLength(3);
    const presentation = text("ppt/presentation.xml");
    expect(presentation).toMatch(/<p:presentation embedTrueTypeFonts="1"/);
    expect(presentation).not.toContain("saveSubsetFonts");
    expect(presentation).toMatch(
      /<p:notesSz [^>]*\/><p:embeddedFontLst><p:embeddedFont><p:font typeface="Brand &quot;Sans&quot; &lt;1&gt;"\/><p:regular r:id="rIdFont1"\/><\/p:embeddedFont><p:embeddedFont><p:font typeface="Brand Sans"\/><p:bold r:id="rIdFont2"\/><\/p:embeddedFont><p:embeddedFont><p:font typeface="Other"\/><p:boldItalic r:id="rIdFont3"\/><\/p:embeddedFont><\/p:embeddedFontLst><p:defaultTextStyle>/
    );
  });

  it("returns the file untouched when there is nothing to embed", () => {
    const bytes = Buffer.from("not even a zip");
    expect(embedFontsInPptx(bytes, [])).toBe(bytes);
  });
});

describe("export note", () => {
  it("joins picture-only slides and missing fonts, naming fonts URI-encoded", () => {
    expect(exportNote([2, 5], ["Brand Sans", "Zürich Grotesk"])).toBe(
      "image-only-slides=2,5;missing-fonts=Brand%20Sans,Z%C3%BCrich%20Grotesk"
    );
    expect(exportNote([], [])).toBe("");
    expect(exportNote([], ["A"])).toBe("missing-fonts=A");
    expect(
      missingFontFamilies({
        missing: [
          { family: "A", reason: "size" },
          { family: "A", reason: "license" }
        ]
      })
    ).toEqual(["A"]);
  });
});

describe.skipIf(!chromiumAvailable())("font embedding (Chromium)", () => {
  it("embeds the webfonts the text uses under the typeface its runs name", async () => {
    const root = makeTempDirSync("mokun-deck-fonts-");
    copyFileSync(WOFF2, path.join(root, "brand.woff2"));
    const deck = await exportEditableDeck(brandDeck(TWO_FACES), { title: "fonts", baseDir: root });
    expect(deck).not.toBeNull();
    expect(deck!.fonts.missing).toEqual([]);
    expect(deck!.fonts.parts.map((part) => [part.family, part.bold])).toEqual([
      ["Brand Sans", false],
      ["Brand Sans", true]
    ]);
    const files = unzipSync(new Uint8Array(deck!.body));
    expect(
      Object.keys(files)
        .filter((name) => name.startsWith("ppt/fonts/"))
        .sort()
    ).toEqual(["ppt/fonts/font1.fntdata", "ppt/fonts/font2.fntdata"]);
    const presentation = strFromU8(files["ppt/presentation.xml"]!);
    expect(presentation).toContain(
      '<p:embeddedFont><p:font typeface="Brand Sans"/><p:regular r:id="rIdFont1"/><p:bold r:id="rIdFont2"/></p:embeddedFont>'
    );
    expect(strFromU8(files["ppt/slides/slide1.xml"]!)).toContain('typeface="Brand Sans"');
    expect(strFromU8(files["[Content_Types].xml"]!)).toContain('Extension="fntdata"');
    const [regular, bold] = ["font1", "font2"].map((name) =>
      eotFont(files, `ppt/fonts/${name}.fntdata`)
    );
    expect([regular!, bold!].map((font) => nameString(readNames(font.tables), 1))).toEqual([
      "Brand Sans",
      "Brand Sans"
    ]);
    expect(nameString(readNames(bold!.tables), 2)).toBe("Bold");
    expect(bold!.tables.get("OS/2")!.readUInt16BE(4)).toBe(700);
  }, 90_000);

  it("does not embed a font whose licence forbids it, and says so in the export note", async () => {
    const root = makeTempDirSync("mokun-deck-fonts-");
    restrictedCopy(path.join(root, "brand.woff2.ttf"));
    const html = brandDeck(
      TWO_FACES.replaceAll("brand.woff2", "brand.woff2.ttf").replaceAll(
        'format("woff2")',
        'format("truetype")'
      )
    );
    const page = path.join(root, "deck.html");
    writeFileSync(page, html);
    const result = await exportHtmlArtifact(page, "pptx", root);
    if (!result.ok) throw new Error("export failed");
    expect(result.note).toBe("missing-fonts=Brand%20Sans");
    const files = unzipSync(new Uint8Array(result.body));
    expect(Object.keys(files).some((name) => name.startsWith("ppt/fonts/"))).toBe(false);
    expect(strFromU8(files["ppt/presentation.xml"]!)).not.toContain("embeddedFontLst");
    expect(strFromU8(files["ppt/slides/slide1.xml"]!)).toContain('typeface="Brand Sans"');
  }, 90_000);

  describe("characters outside the embedded subset", () => {
    const FACES = (cyrillicFile: string) => `
@font-face { font-family: "Brand Sans"; src: url(latin.woff2) format("woff2"); font-weight: 400;
  unicode-range: U+0000-00FF; }
@font-face { font-family: "Brand Sans"; src: url(${cyrillicFile}) format("truetype"); font-weight: 400;
  unicode-range: U+0400-04FF; }`;
    const textDeck = (faces: string, text: string): string =>
      brandDeck(faces).replace(/<h1>[^<]*<\/h1><p>[^<]*<\/p>/, `<p>${text}</p>`);

    async function exportWith(cyrillicFile: Buffer, text: string) {
      const root = makeTempDirSync("mokun-deck-fonts-");
      copyFileSync(WOFF2, path.join(root, "latin.woff2"));
      writeFileSync(path.join(root, "cyrillic.ttf"), cyrillicFile);
      return exportEditableDeck(textDeck(FACES("cyrillic.ttf"), text), {
        title: "subsets",
        baseDir: root
      });
    }

    it("has a cmap lookup that tells the fixtures apart", async () => {
      const latin = cmapCovers(parseSfnt(readFileSync(TTF))!.tables)!;
      expect(latin("D".codePointAt(0)!)).toBe(true);
      expect(latin("Ж".codePointAt(0)!)).toBe(false);
      const both = cmapCovers(parseSfnt(readFileSync(LIBERATION))!.tables)!;
      expect(["D", "Ж", "é"].map((char) => both(char.codePointAt(0)!))).toEqual([true, true, true]);
    });

    it("picks the subset file that covers all the text when one exists", async () => {
      const deck = await exportWith(readFileSync(LIBERATION), "Dark Привет");
      expect(deck!.fonts.missing).toEqual([]);
      expect(deck!.fonts.parts).toHaveLength(1);
      const font = eotFont(unzipSync(new Uint8Array(deck!.body)), "ppt/fonts/font1.fntdata");
      expect(cmapCovers(font.tables)!("Ж".codePointAt(0)!)).toBe(true);
      expect(cmapCovers(font.tables)!("D".codePointAt(0)!)).toBe(true);
    }, 90_000);

    it("embeds the best subset and reports the family when no file covers all the text", async () => {
      const cyrillicOnly = await subsetFont(readFileSync(LIBERATION), "Привет", {
        targetFormat: "sfnt"
      });
      const deck = await exportWith(cyrillicOnly, "Dark Привет");
      expect(deck!.fonts.parts).toHaveLength(1);
      expect(deck!.fonts.missing).toEqual([{ family: "Brand Sans", reason: "partial" }]);
      expect(missingFontFamilies(deck!.fonts)).toEqual(["Brand Sans"]);
    }, 90_000);

    it("does not count a character no subset of the family reaches", async () => {
      const root = makeTempDirSync("mokun-deck-fonts-");
      copyFileSync(WOFF2, path.join(root, "latin.woff2"));
      const latinOnly = `@font-face { font-family: "Brand Sans"; src: url(latin.woff2) format("woff2");
        font-weight: 400; unicode-range: U+0000-00FF; }`;
      const deck = await exportEditableDeck(textDeck(latinOnly, "Dark Привет"), {
        title: "latin",
        baseDir: root
      });
      expect(deck!.fonts.parts).toHaveLength(1);
      expect(deck!.fonts.missing).toEqual([]);
    }, 90_000);
  });

  it("leaves system fonts alone and reports nothing", async () => {
    const deck = await exportEditableDeck(brandDeck("").replaceAll("Brand Sans", "Arial"), {
      title: "system"
    });
    expect(deck!.fonts).toEqual({ parts: [], missing: [], mergedWeights: [] });
  }, 90_000);

  it("reads a cross-origin stylesheet through the render network and embeds its font", async () => {
    const css = `@font-face { font-family: "Brand Sans"; font-weight: 400;
      src: url(https://fonts.example.test/files/brand.woff2) format("woff2"); }`;
    const font = readFileSync(WOFF2);
    const requested: string[] = [];
    vi.stubGlobal("fetch", async (input: URL | string) => {
      const url = String(input);
      requested.push(url);
      return url.endsWith(".css")
        ? new Response(css, { headers: { "content-type": "text/css" } })
        : new Response(new Uint8Array(font), { headers: { "content-type": "font/woff2" } });
    });
    const html = brandDeck(
      "",
      '<link rel="stylesheet" href="https://fonts.example.test/css/brand.css">'
    );
    const fonts = await withArtifactPage(
      html,
      {
        width: 1920,
        height: 1080,
        allowRequest: (url, type) =>
          url.hostname === "fonts.example.test" && ["stylesheet", "font"].includes(type)
      },
      async (page, load, network) => {
        await load();
        return collectDeckFonts(page, network, [slideWith(run("Harbor update"))]);
      }
    );
    expect(fonts?.missing).toEqual([]);
    expect(fonts?.parts.map((part) => part.family)).toEqual(["Brand Sans"]);
    expect(requested.some((url) => url.endsWith("brand.woff2"))).toBe(true);
  }, 90_000);

  it("reports a webfont whose file the render network cannot deliver", async () => {
    const css = `@font-face { font-family: "Brand Sans"; font-weight: 400;
      src: url(https://fonts.example.test/files/brand.woff2) format("woff2"); }`;
    vi.stubGlobal("fetch", async (input: URL | string) =>
      String(input).endsWith(".css")
        ? new Response(css, { headers: { "content-type": "text/css" } })
        : new Response("gone", { status: 404 })
    );
    const html = brandDeck(
      "",
      '<link rel="stylesheet" href="https://fonts.example.test/css/brand.css">'
    );
    const fonts = await withArtifactPage(
      html,
      {
        width: 1920,
        height: 1080,
        allowRequest: (url) => url.hostname === "fonts.example.test"
      },
      async (page, load, network) => {
        await load();
        return collectDeckFonts(page, network, [slideWith(run("Harbor update"))]);
      }
    );
    expect(fonts).toEqual({
      parts: [],
      missing: [{ family: "Brand Sans", reason: "unloaded" }],
      mergedWeights: []
    });
  }, 90_000);
});
