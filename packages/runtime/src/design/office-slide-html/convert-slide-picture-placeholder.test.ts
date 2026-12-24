import { createRequire } from "node:module";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { exportEditableDeck } from "../../tools/artifact/artifact-export-pptx-editable.js";
import { disposeAllWarmBrowsers } from "../../tools/browser-verify/warm-session.js";
import { OoxmlPackage } from "../../tools/office-edit/ooxml-package.js";
import { type DeckSpec, para, pic, sp } from "../fixtures/office/build-slide-deck.js";
import { buildSampleTemplate } from "../fixtures/office/build-template.js";
import { convertDeck as convert } from "../fixtures/office/convert-slide.js";
import { probe } from "../fixtures/office/slide-probe.js";

function chromiumAvailable(): boolean {
  try {
    const require = createRequire(import.meta.url);
    const { chromium } = require("playwright") as typeof import("playwright");
    return existsSync(chromium.executablePath());
  } catch {
    return false;
  }
}

afterAll(async () => {
  await disposeAllWarmBrowsers();
});

const PHOTO_BOX = { x: 609_600, y: 1_500_000, cx: 4_800_000, cy: 3_600_000 };

/** A "Gallery" layout whose picture placeholder and content placeholder hold the pictures of the slide below. */
const gallery = (): DeckSpec => ({
  layouts: [
    {
      name: "Gallery",
      shapes:
        sp({ name: "Photo holder", ph: { type: "pic", idx: 13 }, box: PHOTO_BOX }) +
        sp({
          name: "Content holder",
          ph: { idx: 1 },
          box: { x: 6_400_000, y: 1_500_000, cx: 4_800_000, cy: 3_600_000 }
        })
    }
  ],
  slides: [
    {
      layout: 1,
      rels: [
        ["rId7", "image", "../media/pier.png"],
        ["rId8", "image", "../media/dock.png"],
        ["rId9", "image", "../media/mark.png"]
      ],
      shapes:
        sp({ name: "Title", ph: { type: "title" }, paragraphs: para("Dockside") }) +
        pic({ name: "Pier", embed: "rId7", ph: { type: "pic", idx: 13 }, alt: "The north pier" }) +
        pic({ name: "Dock", embed: "rId8", ph: { idx: 1 }, alt: "The east dock" }) +
        pic({
          name: "Mark",
          embed: "rId9",
          alt: "Harbor mark",
          box: { x: 100_000, y: 100_000, cx: 400_000, cy: 400_000 }
        })
    }
  ]
});

describe("convertSlideToHtml: pictures in placeholders", () => {
  it("declares the picture placeholder an image slot and an image sat in, and leaves a free picture alone", async () => {
    const { html } = await convert(gallery());
    const pier = probe(html, "Pier");
    expect(pier.attrs).toContain("data-image-slot");
    expect(pier.attrs).toContain('data-ph="pic"');
    expect(pier.attrs).toContain('data-ph-idx="13"');
    // a picture in a content placeholder is declared the same way
    const dock = probe(html, "Dock");
    expect(dock.attrs).toContain('data-ph="pic" data-ph-idx="1"');
    expect(probe(html, "Mark").attrs).not.toContain("data-ph");
  });

  it("declares it on the image itself where the file is kept", async () => {
    const { html } = await convert(gallery(), {
      media: (part) => (part.endsWith("pier.png") ? "design-system/assets/pier.png" : undefined)
    });
    const pier = probe(html, "Pier");
    expect(pier.tag).toBe("img");
    expect(pier.attrs).toContain('data-ph="pic" data-ph-idx="13"');
    expect(pier.attrs).toContain('alt="The north pier"');
  });

  it("declares a cropped picture on the box that clips it", async () => {
    const spec = gallery();
    spec.slides[0]!.shapes = pic({
      name: "Pier",
      embed: "rId7",
      ph: { type: "pic", idx: 13 },
      alt: "The north pier",
      srcRect: '<a:srcRect l="10000" r="10000"/>'
    });
    const { html } = await convert(spec, { media: () => "design-system/assets/pier.png" });
    const pier = probe(html, "Pier");
    expect(pier.tag).toBe("div");
    expect(pier.attrs).toContain('data-ph="pic" data-ph-idx="13"');
    expect(pier.inner).toContain("<img");
    expect(pier.inner).not.toContain("data-ph");
  });
});

const STAGE = readFileSync(
  new URL("../../../design-pack/parts/deck-stage.html", import.meta.url),
  "utf8"
);
const STAGE_STYLE = /<style data-deck-stage>[\s\S]*?<\/style>/.exec(STAGE)![0];
const STAGE_SCRIPT = /<script data-deck-stage>[\s\S]*?<\/script>/.exec(STAGE)![0];

/** A template with the layout the slide above sits on: a picture placeholder (13) and a content placeholder (1). */
async function galleryTemplate() {
  const root = await makeTempDir("mokun-roundtrip-picph-");
  const file = path.join(root, "Gallery Sample.potx");
  const box = { x: 609_600, y: 1_500_000, cx: 4_800_000, cy: 3_600_000 };
  writeFileSync(
    file,
    buildSampleTemplate({
      masters: [
        {
          placeholders: [{ type: "title", name: "Master Title", box }],
          layouts: [
            {
              name: "Gallery",
              placeholders: [
                { type: "title", name: "Title 1" },
                { type: "pic", idx: 13, name: "Picture Placeholder 2", box },
                { idx: 1, name: "Content Placeholder 3", box: { ...box, x: 6_400_000 } }
              ]
            }
          ]
        }
      ]
    })
  );
  return { file, catalog: { slideRatio: "16:9", layouts: [{ name: "Gallery" }] } };
}

describe.skipIf(!chromiumAvailable())(
  "pictures in placeholders through the editable export (Chromium)",
  () => {
    it("writes the converted slide's pictures back as the layout's picture and content placeholders", async () => {
      const { html } = await convert(gallery());
      const page = `<!doctype html><html><head><title>Round trip</title>${STAGE_STYLE}<style>body{margin:0}</style></head><body><div data-deck>${html}</div>${STAGE_SCRIPT}</body></html>`;
      const deck = await exportEditableDeck(page, {
        title: "round trip",
        template: await galleryTemplate()
      });
      if (!deck) throw new Error("no editable deck");
      expect(deck.pictureSlides).toEqual([]);
      const pkg = await OoxmlPackage.open(deck.body);
      const xml = pkg.text("ppt/slides/slide1.xml")!;
      const holders = [...xml.matchAll(/<p:ph\b[^>]*\/>/g)].map((match) => match[0]);
      expect(holders).toEqual(
        expect.arrayContaining([
          '<p:ph type="title"/>',
          '<p:ph type="pic" idx="13"/>',
          '<p:ph idx="1"/>'
        ])
      );
      // the two empty slots are empty placeholders at their frames; the free picture is not a placeholder
      const frames = [...xml.matchAll(/<p:sp>[\s\S]*?<\/p:sp>/g)].filter(
        (m) => !m[0].includes("<a:t>")
      );
      expect(frames.map((m) => /<p:ph\b[^>]*\/>/.exec(m[0])?.[0])).toEqual([
        '<p:ph type="pic" idx="13"/>',
        '<p:ph idx="1"/>'
      ]);
    }, 120_000);
  }
);
