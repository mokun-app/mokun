import { describe, expect, it } from "vitest";
import {
  elementIsBusy,
  outlinedSelector,
  pickName,
  pickSelectors,
  placeTags,
  type ElementJob
} from "./design-element-jobs.js";
import type { DesignPicked } from "./use-design-select.js";

const job = (id: number, over: Partial<ElementJob> = {}): ElementJob => ({
  id,
  pageKey: "s1/a.html",
  selectors: [`#el-${id}`],
  name: "Heading",
  phase: "working",
  ...over
});

const picked = (selectors: string[], label = "h1 · Ride Vienna"): DesignPicked => ({
  target: {
    anchor: {
      selector: selectors[0]!,
      label,
      rect: { x: 0, y: 0, width: 10, height: 10 },
      viewport: { width: 100, height: 100 }
    },
    style: {}
  },
  element: {},
  elements: selectors.map((selector) => ({ selector }))
});

describe("what a job names", () => {
  it("takes the primary selector first and every other element of a collection once", () => {
    expect(pickSelectors(picked(["#a", "#b", "#a"]))).toEqual(["#a", "#b"]);
    expect(pickSelectors({ ...picked(["#a"]), elements: [{ tag: "h1" }] })).toEqual(["#a"]);
  });

  it("calls one element by its plain name and several by their count", () => {
    expect(pickName(picked(["#a"]))).toBe("Heading");
    expect(pickName(picked(["#a", "#b", "#c"]))).toBe("3 elements");
  });
});

describe("when the bar waits", () => {
  it("waits for an element Mokun is working on, by any of the selectors, and not for a finished change", () => {
    const jobs = [
      job(1, { selectors: ["#a", "#b"] }),
      job(2, { selectors: ["#c"], phase: "turn" }),
      job(3, { selectors: ["#d"], phase: "changed", runId: "r" })
    ];
    expect(elementIsBusy(jobs, "#b")).toBe(true);
    expect(elementIsBusy(jobs, "#c")).toBe(true);
    expect(elementIsBusy(jobs, "#d")).toBe(false);
    expect(elementIsBusy(jobs, "#other")).toBe(false);
    expect(elementIsBusy(jobs, null)).toBe(false);
  });
});

describe("where the tags go", () => {
  it("outlines the newest job's element while nothing is picked", () => {
    expect(outlinedSelector([])).toBeNull();
    expect(outlinedSelector([job(1), job(2)])).toBe("#el-2");
  });

  it("puts the newest job of the outlined element on its box and lists the rest", () => {
    const jobs = [
      job(1, { selectors: ["#a"] }),
      job(2, { selectors: ["#b"] }),
      job(3, { selectors: ["#a"] })
    ];
    const placed = placeTags(jobs, "#a", true);
    expect(placed.anchored?.id).toBe(3);
    expect(placed.docked.map((entry) => entry.id)).toEqual([1, 2]);
  });

  it("lists every tag while the outlined element has no box yet or another one is picked", () => {
    const jobs = [job(1, { selectors: ["#a"] })];
    expect(placeTags(jobs, "#a", false)).toEqual({ anchored: null, docked: jobs });
    expect(placeTags(jobs, "#other", true)).toEqual({ anchored: null, docked: jobs });
    expect(placeTags(jobs, null, true).anchored).toBeNull();
  });
});
