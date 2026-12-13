import { describe, expect, it } from "vitest";

import { frame, para, pic, sp } from "../fixtures/office/build-slide-deck.js";
import { convertDeck as convert } from "../fixtures/office/convert-slide.js";
import { formatHtml } from "../design-html-format.js";
import { escapeHtml } from "./html.js";

const TABLE_URI = "http://schemas.openxmlformats.org/drawingml/2006/table";
const CHART_URI = "http://schemas.openxmlformats.org/drawingml/2006/chart";
const BOX = { x: 609_600, y: 300_000, cx: 6_000_000, cy: 1_800_000 };
const CHART = `<?xml version="1.0"?><c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><c:chart><c:plotArea><c:barChart><c:barDir val="col"/><c:grouping val="clustered"/><c:ser><c:idx val="0"/><c:tx><c:v>Berths</c:v></c:tx><c:cat><c:strLit><c:ptCount val="1"/><c:pt idx="0"><c:v>North</c:v></c:pt></c:strLit></c:cat><c:val><c:numLit><c:ptCount val="1"/><c:pt idx="0"><c:v>14</c:v></c:pt></c:numLit></c:val></c:ser></c:barChart></c:plotArea></c:chart></c:chartSpace>`;
const BULLET = '<a:buChar char="&#8226;"/>';
const CELL = (text: string) =>
  `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>${para(text)}</a:txBody><a:tcPr/></a:tc>`;
const TABLE = `<a:tbl><a:tblPr/><a:tblGrid><a:gridCol w="2000000"/><a:gridCol w="2000000"/></a:tblGrid><a:tr h="500000">${CELL("Pier")}${CELL("Berths")}</a:tr></a:tbl>`;

/** Characters the browser does not show: the source must. */
const INVISIBLE = [
  ["zero-width space", "\u200B"],
  ["zero-width joiner", "\u200D"],
  ["zero-width non-joiner", "‌"],
  ["word joiner", "⁠"],
  ["soft hyphen", "­"],
  ["byte order mark", "﻿"],
  ["left-to-right mark", "‎"],
  ["right-to-left embedding", "‫"],
  ["isolate", "⁧"],
  ["tag character", "\u{E0067}"]
] as const;

const decode = (markup: string): string =>
  markup
    .replace(/&#x([\da-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

describe("escapeHtml: format characters", () => {
  it.each(INVISIBLE)("writes the %s as a numeric reference that decodes to itself", (_, char) => {
    const written = escapeHtml(`a${char}b & <c>`);
    expect(written).not.toContain(char);
    expect(written).toMatch(/^a&#x[\dA-F]+;b &amp; &lt;c&gt;$/);
    expect(decode(written)).toBe(`a${char}b & <c>`);
  });

  it("leaves visible text and the variation selectors of emoji alone", () => {
    const text = "Käse — 港口 ภาษาไทย ❤️";
    expect(escapeHtml(text)).toBe(text);
  });
});

describe("convertSlideToHtml: format characters and slots", () => {
  const spec = {
    layouts: [
      {
        name: "Content",
        shapes: sp({ name: "Footer note", box: BOX, paragraphs: para("Harbor Light") })
      }
    ],
    parts: { "ppt/charts/chart1.xml": CHART },
    slides: [
      {
        layout: 1,
        rels: [
          ["rId5", "chart", "../charts/chart1.xml"],
          ["rId6", "image", "../media/pier.png"]
        ] as Array<[string, string, string]>,
        shapes:
          sp({
            name: "Intro",
            box: BOX,
            paragraphs: para("ท่าเรือ\u200Bใหม่") + para("Second\u200D line")
          }) +
          sp({
            name: "Points",
            box: BOX,
            paragraphs:
              para("Docks reopened", {
                pPr: BULLET
              }) +
              para("Ferries settled", {
                pPr: BULLET
              })
          }) +
          pic({ name: "Pier", embed: "rId6", box: BOX }) +
          frame("Figures", BOX, TABLE_URI, TABLE) +
          frame("Berth chart", BOX, CHART_URI, '<c:chart r:id="rId5"/>')
      }
    ]
  };

  it("writes the text's format characters as references that decode to the original", async () => {
    const { html } = await convert(spec);
    expect(html).toContain("&#x200B;");
    expect(html).toContain("&#x200D;");
    expect(html).not.toMatch(/[\u200B\u200D]/);
    expect(decode(html)).toContain("ท่าเรือ\u200Bใหม่");
    expect(decode(html)).toContain("Second\u200D line");
  });

  it("gives every content element of the slide its own slot, in document order", async () => {
    const { html } = await convert(spec, { media: () => "design-system/assets/pier.png" });
    const slots = [...html.matchAll(/ data-slot="([a-z]+\d+)"/g)].map((match) => match[1]);
    expect(slots).toEqual(["t1", "t2", "t3", "t4", "img1", "tbl1", "t5", "t6", "chart1"]);
    expect(new Set(slots).size).toBe(slots.length);
    expect(html).toMatch(/<img data-slot="img1" src="design-system\/assets\/pier\.png"/);
    expect(html).toMatch(/<table [^>]*data-slot="tbl1"/);
    expect(html).toMatch(/<script [^>]*data-mokun-chart-data data-slot="chart1">/);
    expect(html).toMatch(/<li [^>]*data-slot="t3">Docks reopened/);
  });

  it("numbers an image slot that the file policy left empty like any other picture", async () => {
    const { html } = await convert(spec);
    expect(html).toMatch(/<div data-image-slot data-slot="img1" role="img"/);
  });

  it("leaves the layout's chrome without slots", async () => {
    const { html } = await convert(spec);
    const chrome = /<div data-name="Footer note" data-layout-part[^>]*>[\s\S]*?<\/div>/.exec(html);
    expect(chrome?.[0]).toBeDefined();
    expect(chrome![0]).not.toContain("data-slot");
  });

  it("numbers the same slide the same way every time", async () => {
    expect((await convert(spec)).html).toBe((await convert(spec)).html);
  });

  it("keeps each slot's text on one line with its anchor once the snippet is formatted", async () => {
    const { html } = await convert(spec, { media: () => "design-system/assets/pier.png" });
    const formatted = formatHtml(html);
    for (const [slot, text] of [
      ["t1", "ท่าเรือ&#x200B;ใหม่"],
      ["t2", "Second&#x200D; line"],
      ["t3", "Docks reopened"],
      ["t4", "Ferries settled"],
      ["t5", "Pier"],
      ["t6", "Berths"]
    ] as const) {
      expect(formatted).toContain(`data-slot="${slot}">${text}`);
    }
  });
});

describe("convertSlideToHtml: icons", () => {
  const icon = (name: string, embed: string, x: number) =>
    pic({ name, alt: name, embed, box: { x, y: 300_000, cx: 400_000, cy: 400_000 } });
  const spec = {
    layouts: [{ name: "Content" }],
    masterShapes: icon("Stamp", "rId8", 9_000_000),
    masterRels: [["rId8", "image", "../media/stamp.svg"]] as Array<[string, string, string]>,
    slides: [
      {
        layout: 1,
        rels: [
          ["rId5", "image", "../media/anchor.svg"],
          ["rId6", "image", "../media/ship.svg"],
          ["rId7", "image", "../media/pier.png"]
        ] as Array<[string, string, string]>,
        shapes:
          icon("Anchor", "rId5", 609_600) +
          pic({
            name: "Pier",
            embed: "rId7",
            box: { x: 2_000_000, y: 300_000, cx: 900_000, cy: 900_000 }
          }) +
          icon("Ship", "rId6", 3_500_000)
      }
    ]
  };
  const media = (part: string) => {
    const name = /([a-z]+)\.(?:svg|png)$/.exec(part)?.[1] ?? "";
    return name === "pier"
      ? "design-system/assets/pier.png"
      : {
          path: `design-system/assets/icons/${name}.svg`,
          icon: { name, color: "D9480F" }
        };
  };

  it("writes a one-color icon as an empty box that masks its file, with an icon slot", async () => {
    const { html } = await convert(spec, { media });
    expect(html).not.toContain("<svg");
    const anchor = /<div data-icon="anchor" data-slot="icon1"[^>]*><\/div>/.exec(html)?.[0];
    expect(anchor).toBeDefined();
    const mask = "url(design-system/assets/icons/anchor.svg) center/contain no-repeat";
    expect(anchor).toContain(
      `;color:var(--accent);background:currentColor;-webkit-mask:${mask};mask:${mask}"`
    );
    expect(html).toMatch(/<div data-icon="ship" data-slot="icon2"/);
  });

  it("numbers icons apart from pictures, and leaves the layout's icons without a slot", async () => {
    const { html } = await convert(spec, { media });
    expect([...html.matchAll(/ data-slot="([a-z]+\d+)"/g)].map((match) => match[1])).toEqual([
      "icon1",
      "img1",
      "icon2"
    ]);
    const stamp = /<div data-icon="stamp"[^>]*>/.exec(html)?.[0];
    expect(stamp).toContain("data-layout-part");
    expect(stamp).not.toContain("data-slot");
    expect(stamp).toContain("mask:url(design-system/assets/icons/stamp.svg)");
  });

  it("keeps a framed icon's round frame outside the mask, which would clip it", async () => {
    const framed = {
      ...spec,
      slides: [
        {
          layout: 1,
          rels: [["rId5", "image", "../media/anchor.svg"]] as Array<[string, string, string]>,
          shapes: pic({
            name: "Anchor",
            alt: "Anchor",
            embed: "rId5",
            box: { x: 609_600, y: 300_000, cx: 400_000, cy: 400_000 },
            geometry: '<a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom>'
          })
        }
      ]
    };
    const { html } = await convert(framed, { media });
    const frame = /<div data-name="Anchor"[^>]*>/.exec(html)?.[0];
    expect(frame).toContain("border-radius:50%");
    expect(frame).not.toContain("mask:");
    const icon = /<div data-icon="anchor" data-slot="icon1"[^>]*><\/div>/.exec(html)?.[0];
    expect(icon).toContain("position:absolute;inset:0");
    expect(icon).toContain("mask:url(design-system/assets/icons/anchor.svg)");
    expect(icon).not.toContain("border-radius");
  });
});
