import { writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { OoxmlPackage } from "../tools/office-edit/ooxml-package.js";
import { readTemplateStructure } from "./design-system-office-catalog.js";
import { applyColorOps } from "./design-system-office-color.js";
import { emptyCensus } from "./design-system-office-fonts.js";
import { readOfficeImport } from "./design-system-office.js";
import { buildPalette, cssGradientAngle } from "../tools/artifact/design-system-office-palette.js";
import { readColorUsage, type OfficeColorUsage } from "./design-system-office-usage.js";
import { parseDesignTokens, renderDesignTokensCss } from "./design-system-tokens.js";
import { renderDesignTokens } from "./design-system-tokens-markdown.js";
import {
  buildSampleTemplate,
  paintedGroup,
  paintedShape,
  SAMPLE_PNG,
  type SampleTemplate
} from "./fixtures/office/build-template.js";
import type { RenderDeckPages } from "./design-system-office-render.js";

/** A theme whose accents are the blue / purple Office-style chart palette. */
const CHART_THEME = {
  accent1: "2A4D9B",
  accent2: "6B3FA0",
  accent3: "7A8590",
  accent4: "1E90C8",
  accent5: "4B5563",
  accent6: "3D2C8D"
};
const FULL_HEIGHT = 6_858_000;
/** Fractions of the 12192000 x 6858000 slide. */
const HALF = { x: 0, y: 0, cx: 6_096_000, cy: FULL_HEIGHT };
const QUARTER = { x: 0, y: 0, cx: 3_048_000, cy: FULL_HEIGHT };

const solid = (color: string): string => `<a:solidFill><a:srgbClr val="${color}"/></a:solidFill>`;
const gradient = (ang: number): string =>
  `<a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="FF5A4F"/></a:gs><a:gs pos="100000"><a:srgbClr val="FF9E1B"/></a:gs></a:gsLst><a:lin ang="${ang}" scaled="0"/></a:gradFill>`;
const textRun = (color: string): string => `<a:rPr lang="en-US">${solid(color)}</a:rPr>`;
const textBox = (color: string) =>
  paintedShape("Text", { x: 0, y: 0, cx: 914_400, cy: 304_800 }, "", textRun(color));

/** Three layouts: a gradient band, a narrower band, and a section layout with a remapped color scheme. */
const BRAND: SampleTemplate = {
  title: "Brand Sample",
  themeColors: CHART_THEME,
  masters: [
    {
      placeholders: [],
      background: `<p:bg><p:bgPr>${solid("FFF4E5")}<a:effectLst/></p:bgPr></p:bg>`,
      layouts: [
        {
          name: "Cover",
          placeholders: [],
          shapes: [
            paintedShape("Band", HALF, gradient(2_700_000)),
            paintedShape("Dot", { x: 0, y: 0, cx: 1_219_200, cy: 685_800 }, solid("FF5A4F")),
            paintedShape(
              "Tiny",
              { x: 0, y: 0, cx: 609_600, cy: 342_900 },
              '<a:solidFill><a:schemeClr val="accent1"><a:lumMod val="50000"/></a:schemeClr></a:solidFill>'
            ),
            ...["0A7E5B", "0A7E5B", "2B2B2B", "2B2B2B", "2B2B2B"].map(textBox)
          ].join("")
        },
        {
          name: "Content",
          placeholders: [],
          shapes: paintedShape("Band", QUARTER, gradient(2_700_000))
        },
        {
          name: "Section",
          placeholders: [],
          clrMapOvr: { bg1: "dk2", tx1: "lt1", bg2: "dk1", tx2: "lt2" },
          shapes: [
            paintedShape(
              "Panel",
              { x: 0, y: 0, cx: 3_048_000, cy: 2_743_200 },
              '<a:solidFill><a:schemeClr val="bg1"/></a:solidFill>'
            ),
            paintedGroup(
              { x: 0, y: 0, cx: 6_096_000, cy: 3_429_000 },
              { cx: 1000, cy: 1000 },
              paintedShape("Inner", { x: 0, y: 0, cx: 500, cy: 500 }, solid("00A6A6"))
            )
          ].join("")
        }
      ]
    }
  ]
};

async function usageOf(template: SampleTemplate): Promise<OfficeColorUsage> {
  const pkg = await OoxmlPackage.open(buildSampleTemplate(template));
  return readColorUsage(pkg, readTemplateStructure(pkg));
}

const shareOf = (usage: OfficeColorUsage, color: string): number | undefined =>
  usage.colors.find((entry) => entry.color === color)?.share;

const fakeRender: RenderDeckPages = async (_deck, pages) =>
  new Map(
    Array.from({ length: pages }, (_, index): [number, Uint8Array] => [index + 1, SAMPLE_PNG])
  );

async function importTokens(template: SampleTemplate) {
  const file = path.join(makeTempDirSync("design-office-usage-"), "brand.potx");
  writeFileSync(file, buildSampleTemplate(template));
  const imported = await readOfficeImport(file, { render: fakeRender });
  const raw = JSON.parse(new TextDecoder().decode(imported.files.get("tokens.json")));
  const tokens = parseDesignTokens(raw)!.color!.tokens;
  return {
    raw,
    tokens,
    values: Object.fromEntries(tokens.map((token) => [token.name, token.value])) as Record<
      string,
      string
    >,
    usage: Object.fromEntries(tokens.map((token) => [token.name, token.usage])),
    readme: new TextDecoder().decode(imported.files.get("README.md"))
  };
}

describe("color census of a template", () => {
  it("weighs fills by area, splits a gradient between its stops and counts text runs", async () => {
    const usage = await usageOf(BRAND);
    expect(usage).toMatchObject({ layouts: 3, slides: 0 });
    // Coral: half the cover as a gradient stop (0.25) + a 1 % dot + a quarter of the content band's stop (0.125).
    expect(shareOf(usage, "FF5A4F")).toBeCloseTo((0.25 + 0.01 + 0.125) / 3, 5);
    expect(shareOf(usage, "FF9E1B")).toBeCloseTo((0.25 + 0.125) / 3, 5);
    expect(usage.colors.find((entry) => entry.color === "0A7E5B")).toMatchObject({
      share: 0,
      textUses: 2
    });
    expect(usage.colors.find((entry) => entry.color === "2B2B2B")?.textUses).toBe(3);
    expect(usage.gradients).toHaveLength(1);
    expect(usage.gradients[0]).toMatchObject({
      angle: 45,
      stops: [
        { color: "FF5A4F", pos: 0 },
        { color: "FF9E1B", pos: 100 }
      ]
    });
    expect(usage.gradients[0]!.share).toBeCloseTo((0.5 + 0.25) / 3, 5);
    expect(usage.backgrounds).toEqual([{ color: "FFF4E5", units: 3 }]);
  });

  it("resolves a scheme color through its lumMod transform", async () => {
    const usage = await usageOf(BRAND);
    expect(applyColorOps("2A4D9B", [{ name: "lumMod", val: 0.5 }])).toBe("15264E");
    // 609600 x 342900 EMU = 0.25 % of the slide.
    expect(shareOf(usage, "15264E")).toBeCloseTo(0.0025 / 3, 6);
  });

  it("applies lumOff after lumMod, and tint / shade in linear light", () => {
    expect(
      applyColorOps("2A4D9B", [
        { name: "lumMod", val: 0.75 },
        { name: "lumOff", val: 0.25 }
      ])
    ).toBe("4670CD");
    expect(applyColorOps("000000", [{ name: "tint", val: 0.5 }])).toBe("BCBCBC");
    expect(applyColorOps("FFFFFF", [{ name: "shade", val: 0.5 }])).toBe("BCBCBC");
    expect(applyColorOps("2A4D9B", [{ name: "alpha", val: 0.2 }])).toBe("2A4D9B");
  });

  it("maps scheme names through the layout's override, else through the master's map", async () => {
    const usage = await usageOf(BRAND);
    // The section layout remaps bg1 to dk2 (1F3A5F): a panel of 25 % x 40 % of the slide.
    expect(shareOf(usage, "1F3A5F")).toBeCloseTo(0.1 / 3, 5);

    const dark = await usageOf({
      themeColors: CHART_THEME,
      masters: [
        {
          placeholders: [],
          clrMap: { bg1: "dk1", tx1: "lt1", bg2: "dk2", tx2: "lt2" },
          layouts: [
            {
              name: "Inherits",
              placeholders: [],
              shapes: paintedShape(
                "Panel",
                HALF,
                '<a:solidFill><a:schemeClr val="bg1"/></a:solidFill>'
              )
            },
            {
              name: "Overrides",
              placeholders: [],
              clrMapOvr: { bg1: "lt1", tx1: "dk1", bg2: "lt2", tx2: "dk2" },
              shapes: paintedShape(
                "Panel",
                QUARTER,
                '<a:solidFill><a:schemeClr val="bg1"/></a:solidFill>'
              )
            }
          ]
        }
      ]
    });
    expect(shareOf(dark, "101820")).toBeCloseTo(0.5 / 2, 5);
    expect(shareOf(dark, "FFFFFF")).toBeCloseTo(0.25 / 2, 5);
  });

  it("scales a group's children by its extent over its child extent", async () => {
    const usage = await usageOf(BRAND);
    // The group covers 50 % x 50 % of the slide; its child is half of it in each direction.
    expect(shareOf(usage, "00A6A6")).toBeCloseTo(0.0625 / 3, 5);
  });

  it("counts slides as units of their own and honours showMasterSp", async () => {
    const usage = await usageOf({
      masters: [
        {
          placeholders: [],
          shapes: paintedShape("Master band", QUARTER, solid("B03A2E")),
          layouts: [
            { name: "Shows master", placeholders: [] },
            { name: "Hides master", placeholders: [], showMasterSp: false }
          ]
        }
      ],
      slides: [
        {
          layout: 1,
          shapes: paintedShape(
            "Hero",
            { x: 0, y: 0, cx: 4_876_800, cy: FULL_HEIGHT },
            solid("8A2BE2")
          )
        },
        {
          layout: 2,
          shapes: [
            paintedShape("Hidden", HALF, solid("2E8B57")).replace(
              'name="Hidden"',
              'name="Hidden" hidden="1"'
            ),
            // The Fallback branch repeats the Choice branch of a compatibility wrapper.
            `<mc:AlternateContent><mc:Choice>${paintedShape("Twin", QUARTER, solid("C71585"))}</mc:Choice><mc:Fallback>${paintedShape("Twin", QUARTER, solid("C71585"))}</mc:Fallback></mc:AlternateContent>`
          ].join("")
        }
      ]
    });
    expect(usage).toMatchObject({ layouts: 2, slides: 2 });
    // Units: 2 layouts + 2 slides. The master band shows on layout 1 and slide 1 only.
    expect(shareOf(usage, "B03A2E")).toBeCloseTo((0.25 + 0.25) / 4, 5);
    expect(shareOf(usage, "8A2BE2")).toBeCloseTo(0.4 / 4, 5);
    expect(shareOf(usage, "C71585")).toBeCloseTo(0.25 / 4, 5);
    expect(shareOf(usage, "2E8B57")).toBeUndefined();
  });
});

describe("OOXML gradient angle as a CSS angle", () => {
  it("turns clockwise-from-x degrees into degrees clockwise from up", () => {
    expect(cssGradientAngle(0)).toBe(90);
    expect(cssGradientAngle(45)).toBe(135);
    expect(cssGradientAngle(90)).toBe(180);
    expect(cssGradientAngle(270)).toBe(0);
    expect(cssGradientAngle(315)).toBe(45);
  });
});

describe("color tokens of a template that paints its brand", () => {
  it("takes the accents from the painted colors and keeps the theme palette for charts", async () => {
    const { values, tokens, usage } = await importTokens(BRAND);
    expect(values).toMatchObject({
      accent: "#FF5A4F",
      "accent-2": "#FF9E1B",
      "accent-3": "#1F3A5F",
      "accent-4": "#00A6A6",
      "accent-5": "#0A7E5B",
      "chart-1": "#2A4D9B",
      "chart-2": "#6B3FA0",
      "chart-6": "#3D2C8D"
    });
    expect(values["accent-6"]).toBeUndefined();
    expect(tokens.slice(0, 2).map((token) => token.name)).toEqual(["accent", "accent-2"]);
    expect(usage.accent).toMatch(/^Painted on 13 % of the template's slide area/);
    expect(usage["accent-5"]).toBe("Text color in 2 runs");
    expect(usage["chart-1"]).toContain("theme accent1");
  });

  it("makes the most painted gradient a CSS token the token pipeline renders", async () => {
    const { values, raw, usage } = await importTokens(BRAND);
    expect(values["gradient-brand"]).toBe("linear-gradient(135deg, #FF5A4F 0%, #FF9E1B 100%)");
    expect(usage["gradient-brand"]).toContain("25 %");
    expect(renderDesignTokensCss(parseDesignTokens(raw))).toContain(
      "--gradient-brand: linear-gradient(135deg, #FF5A4F 0%, #FF9E1B 100%);"
    );
    expect(renderDesignTokens(raw)?.markdown).toContain("linear-gradient(135deg");
  });

  it("prefers the painted background and text color, and keeps the page tint off the accents", async () => {
    const { values, usage } = await importTokens(BRAND);
    expect(values.bg).toBe("#FFF4E5");
    expect(usage.bg).toContain("painted on 3 of 3 layouts and slides");
    expect(values.fg).toBe("#2B2B2B");
    expect(usage.fg).toBe("Most used text color (3 runs)");
    expect(Object.values(values).filter((value) => value === "#FFF4E5")).toHaveLength(1);
    expect(values["accent-on"]).toBe("#2B2B2B");
    expect(values["surface"]).toBe("#EEF2F6");
  });

  it("writes the measured palette, the gradient and the chart palette into the README", async () => {
    const { readme } = await importTokens(BRAND);
    expect(readme).toContain("## Colors");
    expect(readme).toContain("`accent` #FF5A4F — Painted on 13 %");
    expect(readme).toContain("`gradient-brand` linear-gradient(135deg, #FF5A4F 0%, #FF9E1B 100%)");
    expect(readme).toContain(
      "The theme palette (#2A4D9B, #6B3FA0, #7A8590, #1E90C8, #4B5563, #3D2C8D) is kept as `chart-1` to `chart-6`"
    );
  });

  it("falls back to the theme accents in scheme order when nothing colorful is painted", async () => {
    const { values, usage, readme } = await importTokens({
      themeColors: CHART_THEME,
      masters: [
        {
          placeholders: [],
          layouts: [
            {
              name: "Grey",
              placeholders: [],
              shapes: paintedShape("Band", HALF, solid("8C8C8C"))
            }
          ]
        }
      ]
    });
    expect(values).toMatchObject({
      accent: "#2A4D9B",
      "accent-2": "#6B3FA0",
      "accent-6": "#3D2C8D",
      "chart-1": "#2A4D9B"
    });
    expect(values["gradient-brand"]).toBeUndefined();
    expect(usage.accent).toBe("Theme color accent1");
    expect(readme).toContain("The template paints no colorful fills of its own");
  });
});

describe("text colors among the accents", () => {
  const scheme = {
    colors: { dk1: "1B1F4A", lt1: "FFFFFF", dk2: "1B1F4A", lt2: "FFFFFF", accent1: "3366CC" },
    headingFont: "Fjord Sans",
    bodyFont: "Fjord Sans"
  };
  const colorMap = { bg1: "lt1", tx1: "dk1", bg2: "lt2", tx2: "dk2" };
  const usage = (textShare: number): OfficeColorUsage => ({
    layouts: 4,
    slides: 0,
    colors: [
      { color: "E8553C", share: 0.12, textUses: 0 },
      { color: "1B1F4A", share: textShare, textUses: 480 },
      { color: "2F8F6B", share: 0, textUses: 12 }
    ],
    gradients: [],
    backgrounds: [],
    typefaces: emptyCensus()
  });
  const accents = (palette: ReturnType<typeof buildPalette>) =>
    palette.tokens.filter((token) => token.name.startsWith("accent") && token.name !== "accent-on");

  it("leaves out the text color when the template only sets text in it", () => {
    expect(accents(buildPalette(scheme, colorMap, usage(0))).map((token) => token.value)).toEqual([
      "#E8553C",
      "#2F8F6B"
    ]);
  });

  it("keeps the text color as an accent where the template paints areas with it", () => {
    expect(
      accents(buildPalette(scheme, colorMap, usage(0.05))).map((token) => token.value)
    ).toEqual(["#E8553C", "#1B1F4A", "#2F8F6B"]);
  });
});
