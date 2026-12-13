import { describe, expect, it } from "vitest";

import {
  type DeckSpec,
  group,
  para,
  pic,
  prst,
  solid,
  sp
} from "../fixtures/office/build-slide-deck.js";
import { convertDeck as convert } from "../fixtures/office/convert-slide.js";
import { attributeValues, probe } from "../fixtures/office/slide-probe.js";

const BAND = { x: 0, y: 0, cx: 12_192_000, cy: 300_000 };
const oneSlide = (shapes: string, extra: Partial<DeckSpec> = {}): DeckSpec => ({
  layouts: [{ name: "Title &amp; Content" }],
  slides: [{ layout: 1, shapes }],
  ...extra
});

describe("convertSlideToHtml: geometry", () => {
  it("writes a rounded rectangle as a CSS box whose border box is the outline's outer edge", async () => {
    const { html } = await convert(
      oneSlide(
        sp({
          name: "Pill",
          box: { x: 1_000_000, y: 1_000_000, cx: 2_000_000, cy: 1_000_000 },
          geometry: prst("roundRect", { adj: 25000 }),
          fill: solid("D9480F"),
          ln: `<a:ln w="38100">${solid("14202B")}</a:ln>`
        })
      )
    );
    const pill = probe(html, "Pill");
    // the path box is 314.96 x 157.48 at (157.48, 157.48); the 6 px outline adds 3 px on every side
    expect([pill.px("left"), pill.px("top"), pill.px("width"), pill.px("height")]).toEqual([
      154.48, 154.48, 320.96, 163.48
    ]);
    expect(pill.style.border).toBe("6px solid var(--ink)");
    expect(pill.style["border-radius"]).toBe("42.37px");
  });

  it("writes an ellipse as a 50 % radius and insets its text to the inscribed rectangle", async () => {
    const { html } = await convert(
      oneSlide(
        sp({
          name: "Dot",
          box: { x: 0, y: 0, cx: 1_000_000, cy: 1_000_000 },
          geometry: prst("ellipse"),
          fill: solid("D9480F"),
          bodyPr: 'lIns="0" tIns="0" rIns="0" bIns="0" anchor="ctr"',
          paragraphs: para("7")
        })
      )
    );
    const dot = probe(html, "Dot");
    expect(dot.style["border-radius"]).toBe("50%");
    expect(dot.style.padding).toBe("23.06px 23.06px 23.06px 23.06px");
    expect(dot.style["justify-content"]).toBe("center");
  });

  it("draws preset shapes without a CSS equivalent as SVG paths from the preset formulas", async () => {
    const { html } = await convert(
      oneSlide(
        sp({
          name: "Tri",
          box: { x: 0, y: 0, cx: 1_000_000, cy: 500_000 },
          geometry: prst("triangle", { adj: 25000 }),
          fill: solid("D9480F")
        }) +
          sp({
            name: "Arrow",
            box: { x: 0, y: 0, cx: 1_000_000, cy: 500_000 },
            geometry: prst("rightArrow", { adj1: 50000, adj2: 50000 }),
            fill: solid("D9480F")
          }) +
          sp({
            name: "Hex",
            box: { x: 0, y: 0, cx: 1_000_000, cy: 500_000 },
            geometry: prst("hexagon"),
            fill: solid("D9480F")
          })
      )
    );
    // 1,000,000 x 500,000 EMU = 157.48 x 78.74 px
    expect(probe(html, "Tri").inner).toContain('d="M0 78.74L39.37 0L157.48 78.74Z"');
    expect(probe(html, "Arrow").inner).toContain(
      'd="M0 19.69L118.11 19.69L118.11 0L157.48 39.37L118.11 78.74L118.11 59.06L0 59.06Z"'
    );
    expect(probe(html, "Hex").inner).toContain(
      'd="M0 39.37L19.69 0L137.8 0L157.48 39.37L137.8 78.74L19.69 78.74Z"'
    );
  });

  it("takes an unknown preset as its bounding box and says so", async () => {
    const { html, notes } = await convert(
      oneSlide(
        sp({
          name: "Odd",
          box: BAND,
          geometry: prst("wedgeRoundRectCallout"),
          fill: solid("D9480F")
        })
      )
    );
    expect(probe(html, "Odd").style.background).toBe("var(--accent)");
    expect(notes).toEqual(["preset-bounding-box: wedgeRoundRectCallout drawn as its bounding box"]);
  });

  it("converts a custom geometry in its own path space, arcs included", async () => {
    const cust = `<a:custGeom><a:avLst/><a:pathLst><a:path w="200" h="100"><a:moveTo><a:pt x="100" y="0"/></a:moveTo><a:arcTo wR="100" hR="100" stAng="16200000" swAng="5400000"/><a:cubicBezTo><a:pt x="150" y="100"/><a:pt x="50" y="100"/><a:pt x="0" y="100"/></a:cubicBezTo><a:quadBezTo><a:pt x="0" y="50"/><a:pt x="100" y="0"/></a:quadBezTo><a:close/></a:path><a:path w="10" h="10" fill="none"><a:moveTo><a:pt x="0" y="0"/></a:moveTo><a:lnTo><a:pt x="10" y="10"/></a:lnTo></a:path></a:pathLst></a:custGeom>`;
    const { html } = await convert(
      oneSlide(
        sp({
          name: "Free",
          box: { x: 0, y: 0, cx: 1_270_000, cy: 635_000 },
          geometry: cust,
          fill: solid("D9480F"),
          ln: `<a:ln w="12700">${solid("14202B")}</a:ln>`
        })
      )
    );
    const free = probe(html, "Free").inner;
    // 1,270,000 x 635,000 EMU = 200 x 100 px: the first path space is 1:1, the second one is stretched
    expect(free).toContain('d="M100 0A100 100 0 0 1 200 100C150 100 50 100 0 100Q0 50 100 0Z"');
    expect(free).toContain('d="M0 0L200 100"');
    expect(free).toContain("fill:none");
  });

  it("writes dashes, arrowheads and rounded caps on an SVG stroke", async () => {
    const { html } = await convert(
      oneSlide(
        sp({
          name: "Line",
          box: { x: 0, y: 0, cx: 2_000_000, cy: 0 },
          geometry: prst("line"),
          ln: `<a:ln w="25400" cap="rnd">${solid("D9480F")}<a:prstDash val="dash"/><a:tailEnd type="triangle" w="med" len="med"/></a:ln>`
        })
      )
    );
    const line = probe(html, "Line").inner;
    // the line has no height; its SVG still has a drawable canvas
    expect(line).toContain('height="1"');
    expect(line).toContain("stroke:var(--accent)");
    expect(line).toContain("stroke-width:4");
    expect(line).toContain("stroke-dasharray:16 12");
    expect(line).toContain("stroke-linecap:round");
    const id = /marker-end:url\(#(end-\w+)\)/.exec(line)![1]!;
    expect(line).toContain(`<marker id="${id}"`);
  });

  it("writes a gradient fill with the angle conversion the palette uses", async () => {
    const stops =
      '<a:gsLst><a:gs pos="0"><a:srgbClr val="FF0000"/></a:gs><a:gs pos="100000"><a:schemeClr val="accent1"/></a:gs></a:gsLst>';
    const { html } = await convert(
      oneSlide(
        sp({
          name: "Right",
          box: BAND,
          fill: `<a:gradFill>${stops}<a:lin ang="0" scaled="0"/></a:gradFill>`
        }) +
          sp({
            name: "Down",
            box: BAND,
            fill: `<a:gradFill>${stops}<a:lin ang="5400000"/></a:gradFill>`
          })
      )
    );
    expect(probe(html, "Right").style.background).toBe(
      "linear-gradient(90deg, #ff0000 0%, var(--accent) 100%)"
    );
    expect(probe(html, "Down").style.background).toBe(
      "linear-gradient(180deg, #ff0000 0%, var(--accent) 100%)"
    );
  });

  it("turns rotation into a CSS transform and flips into the drawing only", async () => {
    const { html } = await convert(
      oneSlide(
        sp({
          name: "Turned",
          box: { x: 0, y: 0, cx: 1_000_000, cy: 500_000 },
          xfrmAttrs: 'rot="2700000"',
          fill: solid("D9480F")
        }) +
          sp({
            name: "Mirror",
            box: { x: 0, y: 0, cx: 1_000_000, cy: 500_000 },
            xfrmAttrs: 'flipH="1" flipV="1"',
            geometry: prst("rtTriangle"),
            fill: solid("D9480F"),
            paragraphs: para("Label")
          })
      )
    );
    expect(probe(html, "Turned").style.transform).toBe("rotate(45deg)");
    const mirror = probe(html, "Mirror");
    expect(mirror.style.transform).toBeUndefined();
    expect(mirror.inner).toContain(
      '<g transform="matrix(-1 0 0 1 157.48 0) matrix(1 0 0 -1 0 78.74)">'
    );
    expect(mirror.inner.indexOf("Label")).toBeGreaterThan(mirror.inner.indexOf("</svg>"));
  });
});

describe("convertSlideToHtml: groups and pictures", () => {
  it("maps a group's children from its child space and nests them in a container", async () => {
    const { html } = await convert(
      oneSlide(
        group(
          { x: 1_000_000, y: 1_000_000, cx: 2_000_000, cy: 1_000_000 },
          { x: 500, y: 500, cx: 1000, cy: 1000 },
          sp({ name: "Inner", box: { x: 1000, y: 1000, cx: 500, cy: 250 }, fill: solid("D9480F") })
        )
      )
    );
    const container = probe(html, "Group");
    expect([container.px("left"), container.px("width"), container.px("height")]).toEqual([
      157.48, 314.96, 157.48
    ]);
    const inner = probe(container.inner, "Inner");
    // x: (1000 - 500) * 314.96 / 1000, y: (1000 - 500) * 157.48 / 1000, size 500 x 250 scaled the same
    expect([inner.px("left"), inner.px("top"), inner.px("width"), inner.px("height")]).toEqual([
      157.48, 78.74, 157.48, 39.37
    ]);
  });

  it("points a picture at the design system's copy, preferring the SVG", async () => {
    const asked: string[] = [];
    const { html } = await convert(
      {
        layouts: [{ name: "L" }],
        slides: [
          {
            layout: 1,
            rels: [
              ["rId7", "image", "../media/mark.png"],
              ["rId8", "image", "../media/mark.svg"]
            ],
            shapes: pic({
              name: "Mark",
              embed: "rId7",
              svgEmbed: "rId8",
              alt: "Harbor mark",
              box: { x: 0, y: 0, cx: 914_400, cy: 914_400 }
            })
          }
        ]
      },
      {
        media: (part) => (
          asked.push(part),
          part.endsWith(".svg") ? "design-system/assets/harbor-mark.svg" : undefined
        )
      }
    );
    expect(asked[0]).toBe("ppt/media/mark.svg");
    const mark = probe(html, "Mark");
    expect(mark.tag).toBe("img");
    expect(mark.attrs).toContain('src="design-system/assets/harbor-mark.svg"');
    expect(mark.attrs).toContain('alt="Harbor mark"');
    expect(mark.px("width")).toBe(144);
  });

  it("leaves an empty image slot with the alt text where the caller keeps the file out", async () => {
    const { html } = await convert({
      layouts: [{ name: "L" }],
      slides: [
        {
          layout: 1,
          rels: [["rId7", "image", "../media/photo.png"]],
          shapes: pic({
            name: "Photo",
            embed: "rId7",
            alt: "A harbor at dusk",
            geometry: prst("ellipse"),
            box: { x: 0, y: 0, cx: 914_400, cy: 914_400 }
          })
        }
      ]
    });
    const slot = probe(html, "Photo");
    expect(slot.attrs).toContain("data-image-slot");
    expect(slot.attrs).toContain('aria-label="A harbor at dusk"');
    expect(slot.style["border-radius"]).toBe("50%");
    expect(slot.inner).toBe("");
  });

  it("crops by the source rectangle with a clipped, oversized image", async () => {
    const { html } = await convert(
      {
        layouts: [{ name: "L" }],
        slides: [
          {
            layout: 1,
            rels: [["rId7", "image", "../media/photo.png"]],
            shapes: pic({
              name: "Crop",
              embed: "rId7",
              srcRect: '<a:srcRect l="25000" r="25000"/>',
              box: { x: 0, y: 0, cx: 1_000_000, cy: 500_000 }
            })
          }
        ]
      },
      { media: () => "design-system/assets/photo.png" }
    );
    const crop = probe(html, "Crop");
    expect(crop.style.overflow).toBe("hidden");
    expect(crop.inner).toContain("left:-78.74px");
    expect(crop.inner).toContain("width:314.96px");
    expect(attributeValues(crop.inner, "src")).toEqual(["design-system/assets/photo.png"]);
  });
});

describe("convertSlideToHtml: notes", () => {
  it("names autofit, effects and unsupported fills once each", async () => {
    const { notes } = await convert(
      oneSlide(
        sp({ name: "A", box: BAND, bodyPr: "", paragraphs: para("x") }).replace(
          "<a:bodyPr />",
          "<a:bodyPr><a:normAutofit/></a:bodyPr>"
        ) +
          sp({ name: "B", box: BAND, fill: '<a:pattFill prst="pct5"/>' }) +
          sp({ name: "C", box: BAND, fill: solid("D9480F") }).replace(
            "</p:spPr>",
            "<a:effectLst><a:outerShdw/></a:effectLst></p:spPr>"
          )
      )
    );
    expect(notes).toEqual([
      "autofit-ignored: shrink on overflow",
      "fill-skipped: pattFill",
      "effects-ignored: shadows and glows are not drawn"
    ]);
  });
});

describe("convertSlideToHtml: SVG definitions", () => {
  const gradient = (end: string) =>
    `<a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="FF0000"/></a:gs><a:gs pos="100000"><a:srgbClr val="${end}"/></a:gs></a:gsLst><a:lin ang="0"/></a:gradFill>`;

  it("names a gradient by its own content, so equal definitions share an id and different ones do not", async () => {
    const box = { x: 0, y: 0, cx: 1_000_000, cy: 500_000 };
    const { html } = await convert(
      oneSlide(
        sp({ name: "A", box, geometry: prst("triangle"), fill: gradient("0000FF") }) +
          sp({ name: "B", box, geometry: prst("triangle"), fill: gradient("0000FF") }) +
          sp({ name: "C", box, geometry: prst("triangle"), fill: gradient("00FF00") })
      )
    );
    const ids = ["A", "B", "C"].map(
      (name) => /url\(#(grad-\w+)\)/.exec(probe(html, name).inner)![1]
    );
    expect(ids[0]).toBe(ids[1]);
    expect(ids[2]).not.toBe(ids[0]);
  });
});

describe("convertSlideToHtml: style references", () => {
  it("takes fill, outline and text color from the shape's p:style through the theme's format scheme", async () => {
    const style =
      '<p:style><a:lnRef idx="2"><a:schemeClr val="accent1"/></a:lnRef><a:fillRef idx="1"><a:schemeClr val="accent2"/></a:fillRef><a:effectRef idx="0"><a:schemeClr val="accent1"/></a:effectRef><a:fontRef idx="minor"><a:schemeClr val="lt1"/></a:fontRef></p:style>';
    const { html } = await convert(
      oneSlide(
        sp({
          name: "Styled",
          box: { x: 0, y: 0, cx: 2_000_000, cy: 500_000 },
          style,
          paragraphs: para("Label")
        }) +
          sp({
            name: "Overridden",
            box: { x: 0, y: 0, cx: 2_000_000, cy: 500_000 },
            style,
            fill: solid("F2C14E"),
            ln: "<a:ln><a:noFill/></a:ln>"
          })
      )
    );
    const styled = probe(html, "Styled");
    expect(styled.style.background).toBe("#1c7c7d");
    // the second outline style of the theme is 25400 EMU wide: 4 px
    expect(styled.style.border).toBe("4px solid var(--accent)");
    expect(styled.inner).toContain("color:#ffffff");
    const overridden = probe(html, "Overridden");
    expect(overridden.style.background).toBe("#f2c14e");
    expect(overridden.style.border).toBeUndefined();
  });

  it("applies a gradient fill style with the reference color in place of phClr", async () => {
    const { html } = await convert(
      oneSlide(
        sp({
          name: "Sheen",
          box: BAND,
          style:
            '<p:style><a:lnRef idx="0"><a:schemeClr val="accent1"/></a:lnRef><a:fillRef idx="2"><a:srgbClr val="2E7D6B"/></a:fillRef><a:effectRef idx="0"><a:schemeClr val="accent1"/></a:effectRef><a:fontRef idx="minor"/></p:style>'
        })
      )
    );
    expect(probe(html, "Sheen").style.background).toBe(
      "linear-gradient(180deg, #2e7d6b 0%, #1c4b40 100%)"
    );
  });
});
