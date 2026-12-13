import { describe, expect, it } from "vitest";

import { type DeckSpec, para, solid, sp } from "../fixtures/office/build-slide-deck.js";
import { convertDeck as convert } from "../fixtures/office/convert-slide.js";
import { probe } from "../fixtures/office/slide-probe.js";

const BAND = { x: 0, y: 0, cx: 12_192_000, cy: 300_000 };

describe("convertSlideToHtml: layout and master parts", () => {
  const chrome = (name: string, color: string) => sp({ name, box: BAND, fill: solid(color) });
  const spec = (
    slide: { showMasterSp?: boolean } = {},
    layout: { showMasterSp?: boolean } = {}
  ): DeckSpec => ({
    masterShapes:
      chrome("Master Band", "111111") +
      sp({ name: "Master Date", ph: { type: "dt" }, box: BAND, paragraphs: para("prompt") }),
    layouts: [{ name: "Chrome", shapes: chrome("Layout Band", "222222"), ...layout }],
    slides: [{ layout: 1, shapes: sp({ name: "Own", box: BAND, fill: solid("333333") }), ...slide }]
  });

  it("draws the master's, then the layout's chrome, marked, then the slide; placeholders are prompts and stay out", async () => {
    const { html } = await convert(spec());
    expect(probe(html, "Master Band").attrs).toContain("data-layout-part");
    expect(probe(html, "Layout Band").attrs).toContain("data-layout-part");
    expect(probe(html, "Own").attrs).not.toContain("data-layout-part");
    expect(html.indexOf("Master Band")).toBeLessThan(html.indexOf("Layout Band"));
    expect(html.indexOf("Layout Band")).toBeLessThan(html.indexOf("Own"));
    expect(html).not.toContain("Master Date");
    expect(html).not.toContain("Master Title");
  });

  it("hides the master's shapes when the layout says so, and everything when the slide does", async () => {
    const hiddenMaster = (await convert(spec({}, { showMasterSp: false }))).html;
    expect(hiddenMaster).not.toContain("Master Band");
    expect(hiddenMaster).toContain("Layout Band");
    const hiddenAll = (await convert(spec({ showMasterSp: false }))).html;
    expect(hiddenAll).not.toContain("Master Band");
    expect(hiddenAll).not.toContain("Layout Band");
    expect(hiddenAll).toContain("Own");
  });

  it("paints the nearest background on a full-canvas element and marks one that comes from the layout", async () => {
    const withLayoutBg = await convert({
      layouts: [
        {
          name: "Dark",
          background: `<p:bg><p:bgPr>${solid("14202B")}<a:effectLst/></p:bgPr></p:bg>`
        }
      ],
      slides: [{ layout: 1, shapes: "" }]
    });
    const layoutBg = probe(withLayoutBg.html, "Background");
    expect(layoutBg.attrs).toContain("data-layout-part");
    expect(layoutBg.style.background).toBe("var(--ink)");
    const ownBg = await convert({
      layouts: [
        {
          name: "Dark",
          background: `<p:bg><p:bgPr>${solid("14202B")}<a:effectLst/></p:bgPr></p:bg>`
        }
      ],
      slides: [
        {
          layout: 1,
          shapes: "",
          background: `<p:bg><p:bgRef idx="1001"><a:schemeClr val="accent2"/></p:bgRef></p:bg>`
        }
      ]
    });
    const own = probe(ownBg.html, "Background");
    expect(own.attrs).not.toContain("data-layout-part");
    expect(own.style.background).toBe("#1c7c7d");
  });
});

describe("convertSlideToHtml: placeholder matching", () => {
  it("matches a body placeholder to the layout placeholder of its index and takes that list style", async () => {
    const { html } = await convert({
      layouts: [
        {
          name: "Two Columns",
          shapes:
            sp({
              name: "Left",
              ph: { idx: 1 },
              box: { x: 609_600, y: 1_600_000, cx: 5_000_000, cy: 3_000_000 },
              lst: '<a:lvl1pPr marL="0" indent="0"><a:buNone/><a:defRPr sz="2000"/></a:lvl1pPr>',
              paragraphs: para("Prompt")
            }) +
            sp({
              name: "Right",
              ph: { idx: 2 },
              box: { x: 6_600_000, y: 1_600_000, cx: 5_000_000, cy: 3_000_000 },
              paragraphs: para("Prompt")
            })
        }
      ],
      slides: [
        {
          layout: 1,
          shapes:
            sp({ name: "Plain", ph: { idx: 1 }, paragraphs: para("No bullets here") }) +
            sp({ name: "Listed", ph: { idx: 2 }, paragraphs: para("Bullet here") })
        }
      ]
    });
    const plain = probe(html, "Plain");
    expect(plain.px("left")).toBe(96);
    expect(plain.inner).not.toContain("<ul");
    expect(plain.inner).toContain("font-size:40px");
    const listed = probe(html, "Listed");
    expect(listed.px("left")).toBe(1039.37);
    expect(listed.inner).toContain("<ul");
  });

  it("names the placeholder a shape fills, with its index where it is not the first", async () => {
    const { html } = await convert({
      layouts: [{ name: "Title and Content" }],
      slides: [
        {
          layout: 1,
          shapes:
            sp({ name: "Head", ph: { type: "title" }, paragraphs: para("Quarter in brief") }) +
            sp({
              name: "Points",
              ph: { type: "body", idx: 1 },
              paragraphs: para("Docks reopened")
            }) +
            sp({
              name: "Free",
              box: { x: 609_600, y: 4_000_000, cx: 3_000_000, cy: 500_000 },
              paragraphs: para("Loose note")
            })
        }
      ]
    });
    expect(probe(html, "Head").attrs).toContain('data-ph="title"');
    expect(probe(html, "Head").attrs).not.toContain("data-ph-idx");
    expect(probe(html, "Points").attrs).toContain('data-ph="body" data-ph-idx="1"');
    expect(probe(html, "Free").attrs).not.toContain("data-ph");
  });
});

describe("convertSlideToHtml: levels down the inheritance chain", () => {
  const level5 = (color: string, size = "") =>
    `<a:lvl5pPr marL="1828800" indent="-228600"><a:defRPr${size}>${solid(color)}</a:defRPr></a:lvl5pPr>`;
  const sizeOnly = '<a:lvl5pPr><a:defRPr sz="1400"/></a:lvl5pPr>';

  /** A typeless placeholder (`idx 25`) with a paragraph at level 5, over a layout that states only a size. */
  const deck = (chain: {
    master?: string;
    body?: string;
    defaults?: string;
    layoutType?: string;
  }): DeckSpec => ({
    ...(chain.master ? { masterBodyLst: chain.master } : {}),
    txStyles: `<p:txStyles><p:titleStyle><a:lvl1pPr><a:defRPr sz="4400"/></a:lvl1pPr></p:titleStyle><p:bodyStyle>${chain.body ?? ""}</p:bodyStyle><p:otherStyle/></p:txStyles>`,
    defaultText: chain.defaults ?? "",
    layouts: [
      {
        name: "Notes Column",
        shapes: sp({
          name: "Layout Column",
          ph: { ...(chain.layoutType ? { type: chain.layoutType } : {}), sz: "quarter", idx: 25 },
          box: { x: 609_600, y: 1_600_000, cx: 5_000_000, cy: 3_000_000 },
          lst: sizeOnly,
          paragraphs: para("Prompt")
        })
      }
    ],
    slides: [
      {
        layout: 1,
        shapes: sp({
          name: "Column",
          ph: { sz: "quarter", idx: 25 },
          paragraphs: para("Deep point", { pPr: 'lvl="4"' })
        })
      }
    ]
  });

  it("takes each property from the nearest level of the chain that states it: size from the layout, color from the master placeholder", async () => {
    const { html } = await convert(
      deck({
        master: level5("2E7D6B"),
        body: level5("5B8E3A", ' sz="1800"'),
        defaults: level5("B3261E")
      })
    );
    const column = probe(html, "Column");
    expect(column.inner).toContain("font-size:28px");
    expect(column.inner).toContain("color:#2e7d6b");
    expect(column.px("left")).toBe(96);
    // the master placeholder's own level supplies the margin as well
    expect(column.inner).toContain("padding-left:288px");
  });

  it("falls through to the master's body style, then to the presentation default, level by level", async () => {
    const viaBody = await convert(
      deck({ body: level5("5B8E3A", ' sz="1800"'), defaults: level5("B3261E") })
    );
    expect(probe(viaBody.html, "Column").inner).toContain("color:#5b8e3a");
    const viaDefault = await convert(deck({ defaults: level5("B3261E") }));
    expect(probe(viaDefault.html, "Column").inner).toContain("color:#b3261e");
  });

  it("does not take level 1 settings for level 5", async () => {
    const lvl1 = `<a:lvl1pPr><a:defRPr>${solid("2E7D6B")}</a:defRPr></a:lvl1pPr>`;
    const { html } = await convert(deck({ master: lvl1 + level5("5B8E3A") }));
    expect(probe(html, "Column").inner).toContain("color:#5b8e3a");
  });

  it("matches a typeless placeholder to the layout and master placeholders by index before any type", async () => {
    const { html } = await convert({
      layouts: [
        {
          name: "Two Bodies",
          shapes:
            sp({
              name: "First",
              ph: { type: "body", idx: 1 },
              box: { x: 0, y: 0, cx: 3_000_000, cy: 1_000_000 },
              paragraphs: para("Prompt")
            }) +
            sp({
              name: "Second",
              ph: { type: "body", idx: 25 },
              box: { x: 6_000_000, y: 2_000_000, cx: 3_000_000, cy: 1_000_000 },
              paragraphs: para("Prompt")
            })
        }
      ],
      slides: [
        {
          layout: 1,
          shapes: sp({ name: "Typeless", ph: { idx: 25 }, paragraphs: para("Text") })
        }
      ]
    });
    expect(probe(html, "Typeless").px("left")).toBe(944.88);
  });

  it("never inherits from a master placeholder of another kind that happens to share the index", async () => {
    const { html } = await convert({
      masterShapes: sp({
        name: "Master Date",
        ph: { type: "dt", idx: 2 },
        box: { x: 0, y: 6_000_000, cx: 2_000_000, cy: 400_000 },
        lst: `<a:lvl1pPr><a:defRPr sz="1000">${solid("999999")}</a:defRPr></a:lvl1pPr>`,
        paragraphs: para("prompt")
      }),
      masterBodyLst: `<a:lvl1pPr><a:defRPr sz="2200">${solid("2E7D6B")}</a:defRPr></a:lvl1pPr>`,
      layouts: [
        {
          name: "Second Body",
          shapes: sp({
            name: "Layout Body",
            ph: { type: "body", idx: 2 },
            box: { x: 6_000_000, y: 1_600_000, cx: 4_000_000, cy: 2_000_000 },
            paragraphs: para("Prompt")
          })
        }
      ],
      slides: [
        {
          layout: 1,
          shapes: sp({ name: "Body", ph: { type: "body", idx: 2 }, paragraphs: para("Text") })
        }
      ]
    });
    const body = probe(html, "Body").inner;
    expect(body).toContain("color:#2e7d6b");
    expect(body).toContain("font-size:44px");
  });
});
