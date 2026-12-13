import { describe, expect, it } from "vitest";

import { fitSlide, stretchSlide } from "./pptx-template-scale.js";

const DECK = { cx: 12_192_000, cy: 6_858_000 };
const FOUR_THREE = { cx: 9_144_000, cy: 6_858_000 };

const ROOT_FRAME =
  '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';

const slide = (shapes: string): string =>
  `<p:sld><p:cSld><p:spTree><p:nvGrpSpPr/>${ROOT_FRAME}${shapes}</p:spTree></p:cSld></p:sld>`;

const box = (name: string, x: number, y: number, cx: number, cy: number): string =>
  `<p:sp><p:nvSpPr><p:cNvPr id="2" name="${name}"/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm></p:spPr></p:sp>`;

describe("stretchSlide", () => {
  it("scales each axis by its own ratio", () => {
    const out = stretchSlide(
      slide(box("A", 1_200_000, 600_000, 2_400_000, 300_000)),
      DECK,
      FOUR_THREE
    );
    expect(out).toContain('<a:off x="900000" y="600000"/><a:ext cx="1800000" cy="300000"/>');
  });

  it("returns the XML as it is for the same size", () => {
    const xml = slide(box("A", 1, 2, 3, 4));
    expect(stretchSlide(xml, DECK, DECK)).toBe(xml);
  });
});

describe("fitSlide", () => {
  it("scales by the smaller ratio and centres the slide in the frame", () => {
    // 4:3 frame: ratio 0.75 on both axes, 0 margin left/right, (6858000 - 6858000 * 0.75) / 2 above and below.
    const out = fitSlide(slide(box("A", 1_200_000, 600_000, 2_400_000, 300_000)), DECK, FOUR_THREE);
    const margin = (6_858_000 - 6_858_000 * 0.75) / 2;
    expect(out).toContain(
      `<a:off x="900000" y="${Math.round(600_000 * 0.75 + margin)}"/><a:ext cx="1800000" cy="225000"/>`
    );
  });

  it("moves a group by its frame only, its children stay in the group's space", () => {
    const group =
      '<p:grpSp><p:nvGrpSpPr/><p:grpSpPr><a:xfrm><a:off x="1200000" y="600000"/><a:ext cx="4000000" cy="1000000"/><a:chOff x="1200000" y="600000"/><a:chExt cx="4000000" cy="1000000"/></a:xfrm></p:grpSpPr>' +
      box("Child", 1_600_000, 800_000, 400_000, 200_000) +
      "</p:grpSp>";
    const out = fitSlide(slide(group), DECK, FOUR_THREE);
    const margin = Math.round(600_000 * 0.75 + (6_858_000 - 6_858_000 * 0.75) / 2);
    // the group frame moves with the margin; chOff is scaled without it
    expect(out).toContain(`<a:off x="900000" y="${margin}"/><a:ext cx="3000000" cy="750000"/>`);
    expect(out).toContain('<a:chOff x="900000" y="450000"/><a:chExt cx="3000000" cy="750000"/>');
    // the child keeps the group's coordinate space: scaled, not moved
    expect(out).toContain('<a:off x="1200000" y="600000"/><a:ext cx="300000" cy="150000"/>');
    // the shape tree's own frame is not a shape
    expect(out).toContain(ROOT_FRAME);
  });

  it("scales type sizes, line widths and table geometry with the slide", () => {
    const xml = slide(
      '<p:sp><a:ln w="12700"/><a:rPr lang="en-US" sz="2400" b="1"/><a:endParaRPr sz="1800"/><a:bodyPr lIns="91440" tIns="0"/><a:spcPts val="1200"/></p:sp>' +
        '<a:tbl><a:gridCol w="2000000"/><a:tr h="400000"><a:tc><a:tcPr marL="91440" anchor="ctr"/></a:tc></a:tr></a:tbl>'
    );
    const out = fitSlide(xml, DECK, FOUR_THREE);
    expect(out).toContain('<a:ln w="9525"/>');
    expect(out).toContain('<a:rPr lang="en-US" sz="1800" b="1"/>');
    expect(out).toContain('<a:endParaRPr sz="1350"/>');
    expect(out).toContain('<a:bodyPr lIns="68580" tIns="0"/>');
    expect(out).toContain('<a:spcPts val="900"/>');
    expect(out).toContain('<a:gridCol w="1500000"/>');
    expect(out).toContain('<a:tr h="300000">');
    expect(out).toContain('<a:tcPr marL="68580" anchor="ctr"/>');
  });

  it("leaves a slide of the frame's own size alone", () => {
    const xml = slide(box("A", 1, 2, 3, 4));
    expect(fitSlide(xml, DECK, DECK)).toBe(xml);
  });

  it("shrinks a larger frame's ratio the same way: a 10 in wide 16:9 template scales by 0.75", () => {
    const small = { cx: 9_144_000, cy: 5_143_500 };
    const out = fitSlide(slide(box("A", 1_200_000, 600_000, 2_400_000, 300_000)), DECK, small);
    expect(out).toContain('<a:off x="900000" y="450000"/><a:ext cx="1800000" cy="225000"/>');
  });
});
