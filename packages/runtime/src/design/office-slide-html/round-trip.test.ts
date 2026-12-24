import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";

import { strFromU8, unzipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { exportEditableDeck } from "../../tools/artifact/artifact-export-pptx-editable.js";
import { disposeAllWarmBrowsers } from "../../tools/browser-verify/warm-session.js";
import {
  frame,
  openSlideDeck,
  para,
  prst,
  solid,
  sp
} from "../fixtures/office/build-slide-deck.js";
import { formatHtml } from "../design-html-format.js";
import { convertSlideToHtml } from "./index.js";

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

const STAGE = readFileSync(
  new URL("../../../design-pack/parts/deck-stage.html", import.meta.url),
  "utf8"
);
const STAGE_STYLE = /<style data-deck-stage>[\s\S]*?<\/style>/.exec(STAGE)![0];
const STAGE_SCRIPT = /<script data-deck-stage>[\s\S]*?<\/script>/.exec(STAGE)![0];

/** EMU per canvas pixel of a 1920 px wide 16:9 slide. */
const EMU_PER_PX = 6350;

const BORDER = (side: string) =>
  `<a:${side} w="12700"><a:solidFill><a:srgbClr val="14202B"/></a:solidFill></a:${side}>`;
const CELL = (text: string, fill: string) =>
  `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>${para(text)}</a:txBody><a:tcPr>${["lnL", "lnR", "lnT", "lnB"].map(BORDER).join("")}<a:solidFill><a:srgbClr val="${fill}"/></a:solidFill></a:tcPr></a:tc>`;
const TABLE = `<a:tbl><a:tblPr/><a:tblGrid><a:gridCol w="2000000"/><a:gridCol w="2000000"/></a:tblGrid><a:tr h="500000">${CELL("Pier", "EDF1F5")}${CELL("Berths", "EDF1F5")}</a:tr><a:tr h="500000">${CELL("North", "FFFFFF")}${CELL("14", "FFFFFF")}</a:tr></a:tbl>`;
const TABLE_BOX = { x: 6_350_000, y: 4_300_000, cx: 4_000_000, cy: 1_000_000 };
const CHART_BOX = { x: 609_600, y: 4_300_000, cx: 4_800_000, cy: 2_000_000 };
const CHART = `<?xml version="1.0"?><c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><c:chart><c:plotArea><c:barChart><c:barDir val="col"/><c:grouping val="clustered"/><c:ser><c:idx val="0"/><c:tx><c:v>Berths</c:v></c:tx><c:cat><c:strLit><c:ptCount val="2"/><c:pt idx="0"><c:v>North</c:v></c:pt><c:pt idx="1"><c:v>South</c:v></c:pt></c:strLit></c:cat><c:val><c:numLit><c:ptCount val="2"/><c:pt idx="0"><c:v>14</c:v></c:pt><c:pt idx="1"><c:v>9</c:v></c:pt></c:numLit></c:val></c:ser></c:barChart></c:plotArea></c:chart></c:chartSpace>`;

const STAT_BOX = { x: 6_350_000, y: 5_600_000, cx: 4_000_000, cy: 800_000 };
/** Source stops of the gradient number: position (1/1000 %), color, alpha (1/1000 %). */
const STAT_STOPS = [
  [0, "D9480F", 100_000],
  [50_000, "F2C14E", 60_000],
  [100_000, "1C7C7D", 100_000]
] as const;
const STAT_ANGLE = 1_800_000; // 30 degrees
const STAT_FILL = `<a:gradFill><a:gsLst>${STAT_STOPS.map(
  ([pos, color, alpha]) =>
    `<a:gs pos="${pos}"><a:srgbClr val="${color}">${alpha < 100_000 ? `<a:alpha val="${alpha}"/>` : ""}</a:srgbClr></a:gs>`
).join("")}</a:gsLst><a:lin ang="${STAT_ANGLE}" scaled="0"/></a:gradFill>`;

const CARD = { x: 6_350_000, y: 1_900_000, cx: 5_000_000, cy: 2_000_000 };
const DOT = { x: 1_270_000, y: 4_500_000, cx: 1_270_000, cy: 1_270_000 };
const NOTE_BOX = { x: 609_600, y: 6_500_000, cx: 5_000_000, cy: 400_000 };
/** A line-break opportunity the script needs (Thai has no spaces) and a joiner that shapes: both invisible. */
const NOTE_TEXT = "ท่าเรือ\u200Bใหม่ e\u200D1";

interface Exported {
  prst: string | undefined;
  x: number;
  y: number;
  cx: number;
  cy: number;
  text: string;
}

/** The shapes of the exported slide with their frames (EMU) and text. */
function exportedShapes(xml: string): Exported[] {
  return [...xml.matchAll(/<p:sp>[\s\S]*?<\/p:sp>/g)].map(([block]) => {
    const number = (pattern: RegExp) => Number(pattern.exec(block)?.[1] ?? Number.NaN);
    return {
      prst: /<a:prstGeom prst="(\w+)"/.exec(block)?.[1],
      x: number(/<a:off x="(-?\d+)"/),
      y: number(/<a:off x="-?\d+" y="(-?\d+)"/),
      cx: number(/<a:ext cx="(\d+)"/),
      cy: number(/<a:ext cx="\d+" cy="(\d+)"/),
      text: [...block.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((match) => match[1]).join("")
    };
  });
}

describe.skipIf(!chromiumAvailable())("slide HTML through the editable export (Chromium)", () => {
  let slideXml = "";
  let parts: Record<string, Uint8Array> = {};
  const exported = () => exportedShapes(slideXml);

  beforeAll(async () => {
    const { pkg, structure } = await openSlideDeck({
      layouts: [{ name: "Title and Content" }],
      parts: { "ppt/charts/chart1.xml": CHART },
      slides: [
        {
          layout: 1,
          rels: [["rId5", "chart", "../charts/chart1.xml"]],
          shapes:
            sp({ name: "Title", ph: { type: "title" }, paragraphs: para("Harbor review") }) +
            sp({
              name: "Points",
              ph: { type: "body", idx: 1 },
              box: { x: 609_600, y: 1_900_000, cx: 5_200_000, cy: 2_200_000 },
              paragraphs: para("Docks reopened") + para("Ferry timetable settled")
            }) +
            sp({
              name: "Card",
              box: CARD,
              geometry: prst("roundRect", { adj: 12000 }),
              fill: solid("1C7C7D"),
              bodyPr: 'anchor="ctr"',
              paragraphs: para("Quay 7", { pPr: 'algn="ctr"', rPr: `${solid("FFFFFF")}` })
            }) +
            sp({ name: "Dot", box: DOT, geometry: prst("ellipse"), fill: solid("D9480F") }) +
            sp({ name: "Note", box: NOTE_BOX, paragraphs: para(NOTE_TEXT) }) +
            sp({
              name: "Stat",
              box: STAT_BOX,
              paragraphs: para("42 berths", { rAttrs: 'sz="4800" b="1"', rPr: STAT_FILL })
            }) +
            frame(
              "Berths",
              TABLE_BOX,
              "http://schemas.openxmlformats.org/drawingml/2006/table",
              TABLE
            ) +
            frame(
              "Berth chart",
              CHART_BOX,
              "http://schemas.openxmlformats.org/drawingml/2006/chart",
              '<c:chart r:id="rId5"/>'
            )
        }
      ]
    });
    const { html } = convertSlideToHtml(pkg, "ppt/slides/slide1.xml", {
      structure,
      tokens: [],
      media: () => undefined
    });
    const page = `<!doctype html><html><head><title>Round trip</title>${STAGE_STYLE}<style>body{margin:0}</style></head><body><div data-deck>${formatHtml(html)}</div>${STAGE_SCRIPT}</body></html>`;
    const deck = await exportEditableDeck(page, { title: "round trip" });
    if (!deck) throw new Error("no editable deck");
    expect(deck.pictureSlides).toEqual([]);
    parts = unzipSync(new Uint8Array(deck.body));
    slideXml = strFromU8(parts["ppt/slides/slide1.xml"]!);
  }, 120_000);

  it("writes the slide's text as text boxes at the places the source put it", () => {
    const title = exported().find((shape) => shape.text === "Harbor review")!;
    // the master's title frame (96 px, 62.99 px) plus the default insets (14.4 px, 7.2 px)
    expect(title.x).toBeCloseTo(110.4 * EMU_PER_PX, -4);
    expect(title.y).toBeCloseTo(70.2 * EMU_PER_PX, -4);
    const points = exported().find((shape) => shape.text.includes("Docks reopened"))!;
    expect(points.text).toBe("Docks reopenedFerry timetable settled");
    expect(points.x).toBeCloseTo((609_600 / EMU_PER_PX + 14.4) * EMU_PER_PX, -4);
    expect(slideXml).toContain("<a:buChar");
  });

  it("writes the converted placeholders as placeholders of the slide's layout", () => {
    const placeholders = [...slideXml.matchAll(/<p:ph\b[^>]*\/>/g)].map((match) => match[0]);
    expect(placeholders).toEqual(['<p:ph type="title"/>', '<p:ph type="body" idx="1"/>']);
    const title = /<p:sp>(?:(?!<\/p:sp>)[\s\S])*<p:ph type="title"\/>[\s\S]*?<\/p:sp>/.exec(
      slideXml
    )![0];
    expect(title).toContain("Harbor review");
  });

  it("writes the box shapes as native shapes in the same frames", () => {
    const card = exported().find((shape) => shape.prst === "roundRect")!;
    for (const [actual, expected] of [
      [card.x, CARD.x],
      [card.y, CARD.y],
      [card.cx, CARD.cx],
      [card.cy, CARD.cy]
    ] as const) {
      expect(Math.abs(actual - expected)).toBeLessThan(2 * EMU_PER_PX);
    }
    expect(slideXml).toContain('<a:gd name="adj" fmla="val 12000"/>');
    const dot = exported().find((shape) => shape.prst === "ellipse")!;
    for (const [actual, expected] of [
      [dot.x, DOT.x],
      [dot.y, DOT.y],
      [dot.cx, DOT.cx],
      [dot.cy, DOT.cy]
    ] as const) {
      expect(Math.abs(actual - expected)).toBeLessThan(2 * EMU_PER_PX);
    }
    expect(exported().some((shape) => shape.text === "Quay 7")).toBe(true);
  });

  it("writes gradient text back as the gradient fill it was converted from", () => {
    const stat = /<a:r><a:rPr(?:(?!<a:r>)[\s\S])*?<\/a:rPr><a:t>42 berths<\/a:t>/.exec(
      slideXml
    )![0];
    const fill = /<a:gradFill[\s\S]*?<\/a:gradFill>/.exec(stat)![0];
    expect(stat).not.toContain("<a:solidFill>");
    const stops = [
      ...fill.matchAll(/<a:gs pos="(\d+)"><a:srgbClr val="(\w+)"(?:\/>|><a:alpha val="(\d+)"\/>)/g)
    ].map((match) => [Number(match[1]), match[2], Number(match[3] ?? 100_000)]);
    expect(stops).toEqual(STAT_STOPS.map((stop) => [...stop]));
    const angle = Number(/<a:lin ang="(\d+)"/.exec(fill)![1]);
    expect(Math.abs(angle - STAT_ANGLE)).toBeLessThan(60_000);
  });

  it("writes the table as a native table with its cells", () => {
    expect(slideXml).toContain("<a:tbl>");
    for (const text of ["Pier", "Berths", "North", "14"])
      expect(slideXml).toContain(`<a:t>${text}</a:t>`);
    expect(slideXml.match(/<a:gridCol /g)).toHaveLength(2);
  });

  it("keeps the text's format characters and leaves the slot anchors out of the package", () => {
    expect(exported().some((shape) => shape.text === NOTE_TEXT)).toBe(true);
    for (const [name, bytes] of Object.entries(parts)) {
      if (/\.(xml|rels)$/.test(name)) expect(strFromU8(bytes)).not.toContain("data-slot");
    }
  });

  it("writes the declared chart as a native chart with its data", () => {
    const chart = Object.keys(parts).find((name) => /^ppt\/charts\/chart\d+\.xml$/.test(name));
    expect(chart).toBeDefined();
    const xml = strFromU8(parts[chart!]!);
    expect(xml).toContain("<c:barChart>");
    expect(xml).toContain("<c:v>North</c:v>");
    expect(xml).toContain("<c:v>14</c:v>");
  });
});
