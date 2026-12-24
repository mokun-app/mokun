import { describe, expect, it } from "vitest";

import {
  collectSlotUsage,
  planFonts,
  type DeckFontFace,
  type SlotUsage
} from "./deck-font-plan.js";
import type { DeckSlideText, DeckTextRun } from "./deck-slide-text-script.js";

const LATIN: Array<[number, number]> = [[0, 0xff]];
const CYRILLIC: Array<[number, number]> = [[0x400, 0x4ff]];

function face(over: Partial<DeckFontFace> = {}): DeckFontFace {
  return {
    family: "Harbor Sans",
    style: "normal",
    weightMin: 400,
    weightMax: 400,
    ranges: LATIN,
    urls: [{ url: "https://fonts.example/harbor-400.woff2", format: "woff2" }],
    loaded: true,
    ...over
  };
}

function run(text: string, over: Partial<DeckTextRun> = {}): DeckTextRun {
  return {
    text,
    font: "Harbor Sans",
    sizePx: 32,
    bold: false,
    italic: false,
    underline: false,
    strike: false,
    color: "000000",
    alpha: 1,
    spacingPx: 0,
    ...over
  };
}

function slideOf(...runs: DeckTextRun[]): DeckSlideText {
  return {
    width: 1920,
    height: 1080,
    boxes: [
      {
        x: 0,
        y: 0,
        w: 100,
        h: 50,
        wrap: true,
        rtl: false,
        indentPx: 0,
        paragraphs: [{ runs, align: "left", lineHeightPx: 40, spaceBeforePx: 0, level: 0 }]
      }
    ]
  };
}

const usageOf = (...runs: DeckTextRun[]): SlotUsage[] => collectSlotUsage([slideOf(...runs)]);

describe("collectSlotUsage", () => {
  it("groups runs by typeface (any case) and slot, counting weights and code points", () => {
    const usage = usageOf(
      run("Ab b"),
      run("Cd", { font: "harbor sans", weight: 400 }),
      run("Ef", { bold: true, weight: 800 })
    );
    expect(usage).toHaveLength(2);
    const regular = usage.find((slot) => !slot.bold)!;
    expect(regular.family).toBe("Harbor Sans");
    expect(regular.codePoints.get("b".codePointAt(0)!)).toBe(2);
    expect(regular.weights.get(400)).toBe(5);
    expect(usage.find((slot) => slot.bold)!.weights.get(800)).toBe(2);
  });

  it("skips slides that stayed pictures and runs of whitespace only", () => {
    expect(
      collectSlotUsage([null, { width: 1, height: 1, boxes: [], failed: "x" }, slideOf(run(" \n"))])
    ).toEqual([]);
  });
});

describe("planFonts", () => {
  it("gives each slot the face the browser matched and skips system fonts", () => {
    const plan = planFonts(
      usageOf(run("Text"), run("Bold", { bold: true, weight: 700 }), run("Sys", { font: "Arial" })),
      [
        face(),
        face({
          weightMin: 700,
          weightMax: 700,
          urls: [{ url: "https://fonts.example/harbor-700.woff2", format: "woff2" }]
        })
      ]
    );
    expect(plan.slots.map((slot) => [slot.family, slot.bold, slot.weight])).toEqual([
      ["Harbor Sans", false, 400],
      ["Harbor Sans", true, 700]
    ]);
    expect(plan.slots[1]!.faces[0]!.urls[0]!.url).toContain("700");
    expect(plan.unloaded).toEqual([]);
  });

  it("takes the instance of a variable file at the weight the slot shows most", () => {
    const plan = planFonts(
      usageOf(run("Heading", { bold: true, weight: 900 }), run("x", { bold: true, weight: 700 })),
      [face({ weightMin: 200, weightMax: 1000 })]
    );
    expect(plan.slots).toHaveLength(1);
    expect(plan.slots[0]).toMatchObject({ bold: true, weight: 900 });
    expect(plan.mergedWeights).toEqual(["Harbor Sans"]);
  });

  it("does not report weights that map to one face", () => {
    const plan = planFonts(usageOf(run("a", { weight: 300 }), run("b", { weight: 400 })), [face()]);
    expect(plan.mergedWeights).toEqual([]);
    expect(plan.slots).toHaveLength(1);
  });

  it("leaves bold and italic to PowerPoint when the family has no such face", () => {
    const plan = planFonts(
      usageOf(
        run("a"),
        run("b", { bold: true, weight: 700 }),
        run("c", { italic: true, bold: false })
      ),
      [face()]
    );
    expect(plan.slots.map((slot) => [slot.bold, slot.italic])).toEqual([[false, false]]);
  });

  it("matches an italic run to the italic face", () => {
    const plan = planFonts(usageOf(run("slanted", { italic: true })), [
      face(),
      face({ style: "italic", urls: [{ url: "https://fonts.example/i.woff2", format: "woff2" }] })
    ]);
    expect(plan.slots[0]!.faces[0]!.urls[0]!.url).toContain("/i.woff2");
  });

  it("follows CSS font matching when the exact weight is absent", () => {
    const at = (weight: number, weights: number[]) =>
      planFonts(
        usageOf(run("a", { weight })),
        weights.map((value) =>
          face({ weightMin: value, weightMax: value, urls: [{ url: `w${value}`, format: "" }] })
        )
      ).slots[0]?.faces[0]?.urls[0]?.url;
    expect(at(300, [200, 400, 700])).toBe("w200");
    expect(at(400, [300, 500])).toBe("w500");
    expect(at(500, [300, 700])).toBe("w300");
    expect(at(600, [400, 700, 900])).toBe("w700");
    expect(at(600, [300, 400])).toBe("w400");
  });

  it("picks the loaded unicode-range subset that covers most of the slot's text", () => {
    const latin = face({ urls: [{ url: "latin", format: "" }] });
    const cyrillic = face({ ranges: CYRILLIC, urls: [{ url: "cyrillic", format: "" }] });
    const plan = planFonts(usageOf(run("Привет мир a")), [latin, cyrillic]);
    expect(plan.slots[0]!.faces.map((entry) => entry.urls[0]!.url)).toEqual(["cyrillic", "latin"]);
  });

  it("reports a family whose matched faces the browser never loaded", () => {
    const plan = planFonts(usageOf(run("text")), [face({ loaded: false })]);
    expect(plan.slots).toEqual([]);
    expect(plan.unloaded).toEqual(["Harbor Sans"]);
  });
});
