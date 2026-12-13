import { convertSlideToHtml } from "../../office-slide-html/index.js";
import { frame, openSlideDeck, para, pic, prst, solid, sp } from "./build-slide-deck.js";
import { HARBOR_TOKENS } from "./convert-slide.js";

/**
 * The snippet of an invented slide that has every kind of markup the formatter
 * must keep rendering the same: a pre-wrap text box with several runs and a
 * list, a no-wrap box, a shape with custom geometry, a one-color icon and a table.
 */

const TABLE_URI = "http://schemas.openxmlformats.org/drawingml/2006/table";
const BORDER = (side: string) =>
  `<a:${side} w="12700"><a:solidFill><a:srgbClr val="14202B"/></a:solidFill></a:${side}>`;
const cell = (text: string, fill: string) =>
  `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>${para(text)}</a:txBody><a:tcPr>${["lnL", "lnR", "lnT", "lnB"].map(BORDER).join("")}<a:solidFill><a:srgbClr val="${fill}"/></a:solidFill></a:tcPr></a:tc>`;
const TABLE = `<a:tbl><a:tblPr/><a:tblGrid><a:gridCol w="2000000"/><a:gridCol w="2000000"/></a:tblGrid><a:tr h="500000">${cell("Pier", "EDF1F5")}${cell("Berths", "EDF1F5")}</a:tr><a:tr h="500000">${cell("North", "FFFFFF")}${cell("14", "FFFFFF")}</a:tr></a:tbl>`;

const WAVE = `<a:custGeom><a:avLst/><a:pathLst><a:path w="1200" h="200"><a:moveTo><a:pt x="0" y="100"/></a:moveTo>${Array.from(
  { length: 12 },
  (_, i) =>
    `<a:cubicBezTo><a:pt x="${i * 100 + 25}" y="${i % 2 ? 180 : 20}"/><a:pt x="${i * 100 + 75}" y="${i % 2 ? 20 : 180}"/><a:pt x="${i * 100 + 100}" y="100"/></a:cubicBezTo>`
).join("")}<a:close/></a:path></a:pathLst></a:custGeom>`;

const run = (text: string, attrs: string, fill: string) =>
  `<a:r><a:rPr lang="en-US" ${attrs}>${fill}</a:rPr><a:t>${text}</a:t></a:r>`;

const INTRO =
  `<a:p>${run("Harbor ", 'sz="2800" b="1"', solid("D9480F"))}${run("Light", 'sz="2800"', solid("14202B"))}` +
  `${run(" opens its second pier to night traffic ", 'sz="2000" i="1"', solid("1C7C7D"))}` +
  `${run("while the old quay is closed for repairs until spring", 'sz="2000"', solid("14202B"))}</a:p>` +
  para("Second paragraph, with  two  spaces and a trailing space ", { rAttrs: 'sz="1800"' });

const ICON = new TextEncoder().encode(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M9 15l2-6 4 0zM12 3c4.97 0 9 4.03 9 9s-4.03 9-9 9-9-4.03-9-9 4.03-9 9-9z" fill="#D9480F"/></svg>'
);

/** The HTML the converter writes for the invented slide, one icon shown through a mask. */
export async function richSlideHtml(): Promise<string> {
  const { pkg, structure } = await openSlideDeck({
    layouts: [{ name: "Content" }],
    parts: { "ppt/media/compass.svg": ICON },
    slides: [
      {
        layout: 1,
        rels: [["rId3", "image", "../media/compass.svg"]],
        shapes:
          sp({
            name: "Intro",
            box: { x: 609_600, y: 300_000, cx: 6_000_000, cy: 1_800_000 },
            bodyPr: 'wrap="square" anchor="ctr"',
            paragraphs: INTRO
          }) +
          sp({
            name: "Ticker",
            box: { x: 609_600, y: 2_300_000, cx: 3_000_000, cy: 400_000 },
            bodyPr: 'wrap="none"',
            paragraphs: para("Berth 14 — free tonight")
          }) +
          sp({
            name: "Wave",
            box: { x: 609_600, y: 2_900_000, cx: 6_000_000, cy: 800_000 },
            geometry: WAVE,
            fill: solid("1C7C7D")
          }) +
          pic({
            name: "Compass",
            alt: "Compass",
            embed: "rId3",
            box: { x: 7_000_000, y: 300_000, cx: 600_000, cy: 600_000 }
          }) +
          sp({
            name: "Disc",
            box: { x: 7_700_000, y: 300_000, cx: 600_000, cy: 600_000 },
            geometry: prst("ellipse"),
            fill: solid("D9480F")
          }) +
          frame(
            "Figures",
            { x: 7_000_000, y: 1_500_000, cx: 4_000_000, cy: 1_000_000 },
            TABLE_URI,
            TABLE
          )
      }
    ]
  });
  return convertSlideToHtml(pkg, "ppt/slides/slide1.xml", {
    structure,
    tokens: HARBOR_TOKENS,
    media: (part) =>
      part.endsWith("compass.svg")
        ? {
            path: "design-system/assets/icons/compass.svg",
            icon: {
              name: "compass",
              color: "D9480F"
            }
          }
        : undefined
  }).html;
}
