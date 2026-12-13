import { describe, expect, it } from "vitest";

import { OoxmlPackage } from "../tools/office-edit/ooxml-package.js";
import { parseThemeScheme } from "../tools/office-edit/template-theme.js";
import { readTemplateStructure } from "./design-system-office-catalog.js";
import { fontReport, familyOfPanose, planFonts } from "./design-system-office-fonts.js";
import { readColorUsage } from "./design-system-office-usage.js";
import { buildSlideDeck } from "./fixtures/office/build-slide-deck.js";
import { bodyRuns, fontDeck, heading, latin } from "./fixtures/office/font-deck.js";

const CALIBRI_PANOSE = "020F0502020204030204";
const CAMBRIA_PANOSE = "02040503050406030204";

async function plan(options: Parameters<typeof fontDeck>[0]) {
  const pkg = await OoxmlPackage.open(buildSlideDeck(fontDeck(options)));
  const scheme = parseThemeScheme(pkg.text("ppt/theme/theme1.xml") ?? "");
  const usage = readColorUsage(pkg, readTemplateStructure(pkg));
  return { scheme, usage, plan: planFonts(scheme, usage.typefaces) };
}

describe("typeface census", () => {
  it("counts runs by structure: title placeholder runs are headings, the rest is body text", async () => {
    const { usage } = await plan({
      major: latin("Harbor Display"),
      minor: latin("Harbor Text"),
      slides: [
        heading("Quarterly review", latin("Lora", 'pitchFamily="18"')) +
          bodyRuns([
            { text: "one", latin: latin("Lora", 'pitchFamily="18"') },
            { text: "two" },
            { text: "three", latin: latin("+mj-lt") }
          ])
      ]
    });
    const census = usage.typefaces;
    expect(census.runs).toEqual({ title: 1, other: 3 });
    expect(census.faces.get("lora")).toMatchObject({ typeface: "Lora", title: 1, other: 1 });
    expect(census.faces.get("lora")!.hints).toEqual({ pitchFamily: 18 });
    expect(census.faces.get("+mj-lt")).toMatchObject({ title: 0, other: 1 });
  });
});

describe("font roles", () => {
  it("names the theme font first and adds a typeface the slides set widely", async () => {
    const { plan: fonts } = await plan({
      major: latin("Harbor Display", `panose="${CAMBRIA_PANOSE}"`),
      minor: latin("Calibri", `panose="${CALIBRI_PANOSE}"`),
      slides: [
        heading("Title") +
          bodyRuns([
            ...Array.from({ length: 5 }, () => ({
              text: "set in the open family",
              latin: latin("Lora", 'pitchFamily="18"')
            })),
            { text: "inherits" },
            { text: "inherits too" },
            { text: "theme ref", latin: latin("+mn-lt") }
          ])
      ]
    });
    const [display, body] = fonts.roles;
    // The heading keeps its theme font: Lora has no heading run.
    expect(display).toMatchObject({ role: "display", theme: "Harbor Display", generic: "serif" });
    expect(display!.used).toBeUndefined();
    expect(display!.stack).toBe('"Harbor Display", serif');
    // Body: Lora (5 runs) beats the theme font (2 inherited + 1 named); Carlito follows Calibri.
    expect(body).toMatchObject({ role: "body", theme: "Calibri", used: "Lora" });
    expect(body!.stack).toBe('"Calibri", "Carlito", "Lora", sans-serif');
  });

  it("keeps the theme font alone when another typeface sets only a small share of the runs", async () => {
    const { plan: fonts } = await plan({
      minor: latin("Harbor Text"),
      slides: [
        bodyRuns([
          { text: "a" },
          { text: "b" },
          { text: "c" },
          { text: "d" },
          { text: "e" },
          { text: "f", latin: latin("Lora", 'pitchFamily="18"') }
        ])
      ]
    });
    expect(fonts.roles.find((role) => role.role === "body")!.used).toBeUndefined();
  });

  it("adds a typeface the slides set widely even when the theme font has more runs", async () => {
    const { plan: fonts } = await plan({
      minor: latin("Harbor Text"),
      slides: [
        bodyRuns([
          { text: "a" },
          { text: "b" },
          { text: "c" },
          { text: "d", latin: latin("Lora", 'pitchFamily="18"') },
          { text: "e", latin: latin("Lora", 'pitchFamily="18"') }
        ])
      ]
    });
    const body = fonts.roles.find((role) => role.role === "body")!;
    expect(body.used).toBe("Lora");
    expect(body.stack.startsWith('"Harbor Text", "Lora"')).toBe(true);
  });

  it("takes a heading's typeface from its title runs and a +mj reference as the theme heading font", async () => {
    const { plan: fonts } = await plan({
      major: latin("Harbor Display"),
      slides: [
        heading("One", latin("Lora", 'pitchFamily="18"')) +
          heading("Two", latin("Lora", 'pitchFamily="18"')) +
          bodyRuns([{ text: "ref", latin: latin("+mj-lt") }])
      ]
    });
    const display = fonts.roles.find((role) => role.role === "display")!;
    expect(display).toMatchObject({ theme: "Harbor Display", used: "Lora" });
    // Lora states pitchFamily 18 (roman), so the stack ends in serif.
    expect(display.stack).toBe('"Harbor Display", "Lora", serif');
  });

  it("ends every stack in the generic family of the fonts: pitchFamily, panose, else sans-serif", async () => {
    const { plan: fonts } = await plan({
      major: latin("Harbor Mono", 'pitchFamily="49"'),
      minor: latin("Harbor Text"),
      slides: [""]
    });
    const stacks = Object.fromEntries(fonts.roles.map((role) => [role.role, role.stack]));
    expect(stacks).toEqual({
      display: '"Harbor Mono", monospace',
      body: '"Harbor Text", sans-serif'
    });
  });

  it("puts no substitute after a family without a published metric-compatible counterpart", async () => {
    const { plan: fonts } = await plan({
      minor: latin("Harbor Text", `panose="${CAMBRIA_PANOSE}"`),
      slides: [""]
    });
    expect(fonts.roles.find((role) => role.role === "body")!.stack).toBe('"Harbor Text", serif');
  });

  it("reports bundled families, stand-ins and families named only", async () => {
    const { plan: fonts } = await plan({
      major: latin("Harbor Display"),
      minor: latin("Calibri", `panose="${CALIBRI_PANOSE}"`),
      slides: [""]
    });
    const report = fontReport(fonts, {
      faces: [
        {
          family: "Harbor Display",
          weight: "400",
          style: "normal",
          file: "fonts/harbor-display-regular.ttf"
        }
      ],
      skipped: ["Brand Script"]
    });
    expect(report).toMatchObject({
      bundled: ["Harbor Display"],
      withheld: ["Brand Script"],
      substitutes: [{ family: "Calibri", substitute: "Carlito" }],
      named: []
    });
    const open = fontReport(fonts, { faces: [], skipped: [] });
    expect(open.named).toEqual(["Harbor Display"]);
  });
});

describe("familyOfPanose", () => {
  it("reads the family class of a panose", () => {
    expect(familyOfPanose(CALIBRI_PANOSE)).toBe("sans-serif");
    expect(familyOfPanose("020B0604020202020204")).toBe("sans-serif");
    expect(familyOfPanose(CAMBRIA_PANOSE)).toBe("serif");
    expect(familyOfPanose("02020603050405020304")).toBe("serif");
    expect(familyOfPanose("02070309020205020404")).toBe("monospace");
    expect(familyOfPanose("030101010101010101")).toBeUndefined();
    expect(familyOfPanose("03010101010101010101")).toBe("cursive");
    expect(familyOfPanose("04010101010101010101")).toBe("fantasy");
    expect(familyOfPanose("05010101010101010101")).toBeUndefined();
    expect(familyOfPanose("not a panose")).toBeUndefined();
    expect(familyOfPanose(undefined)).toBeUndefined();
  });
});
