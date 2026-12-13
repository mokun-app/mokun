import { readFile, writeFile, rm } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { applyPresentationOoxmlExtras } from "./presentation-ooxml-extras.js";
import type { PresentationSpec } from "./presentation-generator-types.js";
import { makeTempDir } from "@mokun/core/test-support";

describe("presentation OOXML extras", () => {
  it("injects transition, animation, section list, and custom fonts", async () => {
    const JSZipMod = await import("jszip");
    const JSZip = JSZipMod.default ?? JSZipMod;
    const zip = new JSZip();
    zip.file(
      "ppt/slides/slide1.xml",
      `<?xml version="1.0"?><p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"></p:sld>`
    );
    zip.file(
      "ppt/theme/theme1.xml",
      `<a:theme><a:majorFont><a:latin typeface="Calibri"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:theme>`
    );
    zip.file(
      "ppt/presentation.xml",
      `<p:presentation><p:sldIdLst><p:sldId id="256"/></p:sldIdLst></p:presentation>`
    );
    const dir = await makeTempDir("mokun-pptx-");
    const file = path.join(dir, "deck.pptx");
    try {
      await writeFile(file, await zip.generateAsync({ type: "nodebuffer" }));
      const spec: PresentationSpec = {
        title: "Deck",
        theme: { headingFont: "Georgia", bodyFont: "Garamond" },
        slides: [{ layout: "title", title: "Hi", transition: "fade", animation: "appear" }],
        sections: [{ title: "Intro", startSlide: 0 }]
      };
      await applyPresentationOoxmlExtras(file, spec);
      const out = await JSZip.loadAsync(await readFile(file));
      const slide = await out.file("ppt/slides/slide1.xml")!.async("string");
      expect(slide).toContain("<p:transition");
      expect(slide).toContain("<p:fade");
      expect(slide).toContain("<p:timing");
      const theme = await out.file("ppt/theme/theme1.xml")!.async("string");
      expect(theme).toContain('typeface="Georgia"');
      expect(theme).toContain('typeface="Garamond"');
      const presentation = await out.file("ppt/presentation.xml")!.async("string");
      expect(presentation).toContain("sectionLst");
      expect(presentation).toContain('name="Intro"');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("writes the spec's sections over a section list the file already has", async () => {
    const JSZipMod = await import("jszip");
    const JSZip = JSZipMod.default ?? JSZipMod;
    const zip = new JSZip();
    zip.file(
      "ppt/presentation.xml",
      `<p:presentation><p:sldIdLst><p:sldId id="256"/></p:sldIdLst><p:extLst><p:ext uri="{521415D9-36F7-43E2-AB2F-B90AF26B5E84}"><p14:sectionLst xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main"><p14:section name="Old Chapter" id="{00000009-0000-4000-8000-000000000000}"><p14:sldIdLst><p14:sldId id="256"/></p14:sldIdLst></p14:section></p14:sectionLst></p:ext></p:extLst></p:presentation>`
    );
    const dir = await makeTempDir("mokun-pptx-");
    const file = path.join(dir, "deck.pptx");
    await writeFile(file, await zip.generateAsync({ type: "nodebuffer" }));
    const spec: PresentationSpec = {
      title: "Deck",
      slides: [{ layout: "title", title: "Hi" }],
      sections: [{ title: "Intro", startSlide: 0 }]
    };
    await applyPresentationOoxmlExtras(file, spec);
    const out = await JSZip.loadAsync(await readFile(file));
    const presentation = await out.file("ppt/presentation.xml")!.async("string");
    expect(presentation).toContain('name="Intro"');
    expect(presentation).not.toContain("Old Chapter");
    expect(presentation.match(/<p14:sectionLst/g)).toHaveLength(1);
  });
});
