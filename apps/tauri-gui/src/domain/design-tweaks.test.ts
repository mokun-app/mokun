import { describe, expect, it } from "vitest";
import {
  formatTweakNumber,
  mergePreviews,
  readDesignTweaks,
  readPreviewAttributes,
  tweakChanges,
  tweakControl,
  tweakedVariables,
  tweaksAfterWrites
} from "./design-tweaks.js";

const answer = {
  success: true,
  tokens: [],
  tweaks: [
    {
      id: "density",
      label: "Dichte",
      kind: "range",
      var: "--density",
      min: 0.8,
      max: 1.4,
      step: 0.05,
      unit: "",
      value: 1
    },
    {
      id: "accent",
      label: "Akzent",
      kind: "color",
      var: "--accent",
      value: "#ff6a00"
    },
    {
      id: "hero",
      label: "Hero",
      kind: "select",
      attribute: "data-hero",
      options: [
        { label: "Geteilt", value: "split" },
        { label: "Zentriert", value: "centered" }
      ],
      value: null,
      default: "split"
    },
    { id: "motion", label: "Bewegung", kind: "toggle", attribute: "data-motion", value: false }
  ]
};

describe("readDesignTweaks", () => {
  it("reads every declared kind in order", () => {
    const tweaks = readDesignTweaks(answer);
    expect(tweaks.map((tweak) => [tweak.id, tweak.kind])).toEqual([
      ["density", "range"],
      ["accent", "color"],
      ["hero", "select"],
      ["motion", "toggle"]
    ]);
    expect(tweaks[0]).toMatchObject({ min: 0.8, max: 1.4, step: 0.05, value: 1 });
  });

  it("leaves out malformed and repeated entries and tolerates a missing list", () => {
    const tweaks = readDesignTweaks({
      tweaks: [
        { id: "a", label: "A", kind: "range", min: 2, max: 1, value: 1 },
        { id: "b", label: "B", kind: "select", options: [], value: null },
        { id: "c", label: "C", kind: "bogus", value: null },
        { label: "no id", kind: "toggle", value: true },
        { id: "d", label: "D", kind: "toggle", value: true },
        { id: "d", label: "D again", kind: "toggle", value: false },
        "not a record"
      ]
    });
    expect(tweaks.map((tweak) => tweak.id)).toEqual(["d"]);
    expect(readDesignTweaks({ success: true })).toEqual([]);
    expect(readDesignTweaks(null)).toEqual([]);
  });

  it("derives a step when the page gave none", () => {
    const [tweak] = readDesignTweaks({
      tweaks: [{ id: "a", label: "A", kind: "range", min: 0, max: 10, value: 5 }]
    });
    expect(tweak?.step).toBe(0.5);
  });
});

describe("tweakedVariables", () => {
  it("names the custom properties tweaks drive, not attribute targets", () => {
    expect([...tweakedVariables(readDesignTweaks(answer))].sort()).toEqual([
      "--accent",
      "--density"
    ]);
  });
});

describe("tweakControl", () => {
  const [density, accent, hero, motion] = readDesignTweaks(answer);

  it("draws a range as a slider clamped to its bounds", () => {
    expect(tweakControl(density!, undefined)).toMatchObject({
      control: "slider",
      value: 1,
      min: 0.8,
      max: 1.4
    });
    expect(tweakControl(density!, 9)).toMatchObject({ control: "slider", value: 1.4 });
  });

  it("falls back to the page default for a select that is in none of its states", () => {
    expect(tweakControl(hero!, undefined)).toMatchObject({
      control: "choice",
      value: "split",
      segmented: true
    });
    expect(tweakControl(hero!, "centered")).toMatchObject({ value: "centered" });
    expect(tweakControl(hero!, "elsewhere")).toMatchObject({ value: null });
  });

  it("puts a long option list into a menu", () => {
    const [many] = readDesignTweaks({
      tweaks: [
        {
          id: "x",
          label: "X",
          kind: "select",
          attribute: "data-x",
          options: ["a", "b", "c", "d"].map((value) => ({ label: value, value })),
          value: "a"
        }
      ]
    });
    expect(tweakControl(many!, undefined)).toMatchObject({ segmented: false });
  });

  it("maps a toggle to a switch and a color to its text", () => {
    expect(tweakControl(motion!, undefined)).toEqual({ control: "switch", checked: false });
    expect(tweakControl(motion!, true)).toEqual({ control: "switch", checked: true });
    expect(tweakControl(accent!, "#112233")).toEqual({ control: "color", value: "#112233" });
  });
});

describe("tweakChanges and tweaksAfterWrites", () => {
  const tweaks = readDesignTweaks(answer);

  it("lists only drafts that differ from the page, in declared order", () => {
    expect(
      tweakChanges(tweaks, { motion: true, density: 1, accent: "#000000", hero: "split" })
    ).toEqual([
      { id: "accent", value: "#000000" },
      { id: "motion", value: true }
    ]);
    expect(tweakChanges(tweaks, {})).toEqual([]);
  });

  it("shows written values as the page's own afterwards", () => {
    const next = tweaksAfterWrites(tweaks, [{ id: "motion", value: true }]);
    expect(next.find((tweak) => tweak.id === "motion")?.value).toBe(true);
    expect(tweakChanges(next, { motion: true })).toEqual([]);
  });
});

describe("previews", () => {
  it("formats a range value with its unit", () => {
    expect(formatTweakNumber(1.2000001, "")).toBe("1.2");
    expect(formatTweakNumber(24, "px")).toBe("24px");
  });

  it("keeps string and null attributes and drops the rest", () => {
    expect(readPreviewAttributes({ "data-hero": "centered", "data-motion": null, x: 3 })).toEqual({
      "data-hero": "centered",
      "data-motion": null
    });
    expect(readPreviewAttributes({})).toBeUndefined();
    expect(readPreviewAttributes("no")).toBeUndefined();
  });

  it("merges stylesheets in order and attribute maps into one", () => {
    expect(
      mergePreviews([
        { css: ":root{--a:1}", attributes: { "data-hero": "centered" } },
        { css: null },
        { css: ":root{--b:2}", attributes: { "data-motion": null } }
      ])
    ).toEqual({
      css: ":root{--a:1}\n:root{--b:2}",
      attributes: { "data-hero": "centered", "data-motion": null }
    });
    expect(mergePreviews([{ css: null }])).toEqual({ css: null, attributes: null });
  });
});
