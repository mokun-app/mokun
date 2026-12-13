import { writeFile } from "node:fs/promises";
import path from "node:path";

import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { joinSlidePreviews, openSlideSplitDeck } from "./quicklook-deck.js";

const PRESENTATION = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:sldIdLst><p:sldId id="256" r:id="rId2"/><p:sldId id="257" r:id="rId3"/><p:sldId id="258" r:id="rId4"/></p:sldIdLst><p:sldSz cx="9144000" cy="5143500"/><p:extLst><p:ext uri="{521415D9-36F7-43E2-AB2F-B90AF26B5E84}"><p14:sectionLst xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main"><p14:section name="A" id="{1}"><p14:sldIdLst><p14:sldId id="256"/><p14:sldId id="257"/><p14:sldId id="258"/></p14:sldIdLst></p14:section></p14:sectionLst></p:ext><p:ext uri="{EFAFB233-063F-42B5-8137-9DF3F51BA10A}"><p15:sldGuideLst xmlns:p15="http://schemas.microsoft.com/office/powerpoint/2012/main"/></p:ext></p:extLst></p:presentation>`;

async function deckFile(presentation = PRESENTATION): Promise<string> {
  const file = path.join(await makeTempDir("mokun-ql-deck-"), "deck.pptx");
  await writeFile(
    file,
    zipSync({
      "ppt/presentation.xml": strToU8(presentation),
      "ppt/slides/slide1.xml": strToU8("<p:sld/>")
    })
  );
  return file;
}

describe("Quick Look deck split", () => {
  it("copies the deck with one slide listed and the section list dropped", async () => {
    const deck = await openSlideSplitDeck(await deckFile());
    expect(deck?.slideCount).toBe(3);
    const copy = unzipSync(new Uint8Array(deck!.slideCopy(1)));
    const xml = strFromU8(copy["ppt/presentation.xml"]!);
    expect(xml).toContain('<p:sldIdLst><p:sldId id="257" r:id="rId3"/></p:sldIdLst>');
    expect(xml).not.toContain("sectionLst");
    expect(xml).toContain("p15:sldGuideLst");
    expect(strFromU8(copy["ppt/slides/slide1.xml"]!)).toBe("<p:sld/>");
  });

  it("lists slides written as open/close pairs too", async () => {
    const pairs = PRESENTATION.replace(/<p:sldId ([^/]*)\/>/g, "<p:sldId $1></p:sldId>");
    const deck = await openSlideSplitDeck(await deckFile(pairs));
    expect(deck?.slideCount).toBe(3);
    const xml = strFromU8(unzipSync(new Uint8Array(deck!.slideCopy(2)))["ppt/presentation.xml"]!);
    expect(xml).toContain('<p:sldIdLst><p:sldId id="258" r:id="rId4"></p:sldId></p:sldIdLst>');
  });

  it("is not a deck without a slide list", async () => {
    const file = path.join(await makeTempDir("mokun-ql-deck-"), "doc.docx");
    await writeFile(file, zipSync({ "word/document.xml": strToU8("<w:document/>") }));
    expect(await openSlideSplitDeck(file)).toBeNull();
  });

  it("joins previews under the first head, each slide's classes scoped to its section", () => {
    const preview = (n: number) =>
      `<html><head><style>div.slide{width:720}</style></head><body><style type="text/css">.s0.s0.s0 {background:#${n}${n}${n};}</style><div class="slide"><div class="s0">${n}</div></div></body></html>`;
    const html = joinSlidePreviews([preview(1), preview(2)]);
    expect(html.match(/<head>/g)).toHaveLength(1);
    expect(html).toContain(
      '<section><style type="text/css">@scope{.s0.s0.s0 {background:#111;}}</style><div class="slide"><div class="s0">1</div></div></section>'
    );
    expect(html).toContain("@scope{.s0.s0.s0 {background:#222;}}");
  });
});
