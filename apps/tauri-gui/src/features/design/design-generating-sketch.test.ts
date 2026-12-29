import { describe, expect, it } from "vitest";

import { COMPOSITIONS, pageKind, type PageKind } from "./design-generating-compositions.js";
import { makeOutline, outlineLength, trimOutline } from "./design-generating-outline.js";
import { SEGMENT_DURATION, TASK_END, TASK_START, gate, planFor } from "./design-generating-plan.js";
import {
  REFERENCE_ASPECT,
  RESTING_TIME,
  sheetFloat,
  sheetRect,
  sheetSize,
  sketchFrame
} from "./design-generating-sketch.js";

describe("sketchFrame", () => {
  it("is a pure function of time and seed", () => {
    expect(sketchFrame(4.2, 7)).toEqual(sketchFrame(4.2, 7));
    expect(sketchFrame(4.2, 7)).not.toEqual(sketchFrame(4.2, 8));
  });

  it("starts with an empty sheet that draws shapes on, then rests fully drawn, filled and annotated", () => {
    expect(sketchFrame(0, 0).items.every((item) => item.draw === 0 || item.alpha === 0)).toBe(true);
    const resting = sketchFrame(RESTING_TIME, 0);
    const composition = COMPOSITIONS.unknown[0]!;
    expect(resting.items).toHaveLength(composition.primitives.length);
    expect(resting.items.every((item) => item.draw > 0.99)).toBe(true);
    expect(resting.items.some((item) => item.fill > 0.2)).toBe(true);
    expect(resting.dimensions.every((mark) => mark.alpha > 0.9)).toBe(true);
  });

  it("never blanks while the sketch morphs into the next layout", () => {
    for (let time = 0; time < SEGMENT_DURATION * 5; time += 0.5) {
      expect(sketchFrame(time, 3).items.length, `t=${time}`).toBeGreaterThan(5);
    }
  });

  it("keeps later shapes waiting for the written part of the page, but never past the clock", () => {
    const early = sketchFrame(2.5, 0, REFERENCE_ASPECT, 0, "website");
    const written = sketchFrame(2.5, 0, REFERENCE_ASPECT, 1, "website");
    const drawn = (frame: typeof early): number =>
      frame.items.reduce((sum, item) => sum + item.draw, 0);
    expect(drawn(early)).toBeLessThan(drawn(written));
    expect(gate(14, 15, 0, 5)).toBeLessThan(0.1);
    expect(gate(14, 15, 0, 9)).toBe(1);
    expect(gate(14, 15, null, 0)).toBe(1);
  });

  it("treats a negative time as the start", () => {
    expect(sketchFrame(-3, 1)).toEqual(sketchFrame(0, 1));
  });
});

describe("plan", () => {
  it("schedules only the shapes new to a segment, inside the drawing window, in order", () => {
    const plan = planFor(1, 0, REFERENCE_ASPECT);
    expect(plan.tasks).toHaveLength(plan.appearing);
    let cursor = TASK_START - 1e-9;
    for (const task of plan.tasks) {
      expect(task.start).toBeGreaterThanOrEqual(cursor);
      expect(task.end).toBeLessThanOrEqual(TASK_END + 1e-9);
      cursor = task.end;
    }
    expect(planFor(1, 0, REFERENCE_ASPECT)).toBe(plan);
  });

  it("cycles the compositions by seed", () => {
    expect(planFor(0, 1, REFERENCE_ASPECT, "website").current).toBe(COMPOSITIONS.website[1]);
    expect(planFor(0, -1, REFERENCE_ASPECT, "website").current).toBe(COMPOSITIONS.website[1]);
  });
});

describe("sketch kinds", () => {
  const kinds = (aspect = REFERENCE_ASPECT) =>
    Object.keys(COMPOSITIONS).map((kind) =>
      JSON.stringify(sketchFrame(RESTING_TIME, 0, aspect, null, kind as PageKind).items)
    );

  it("draws each output type as its own kind of page", () => {
    expect(new Set(kinds()).size).toBe(kinds().length);
    expect(pageKind("deck")).toBe("slides");
    expect(pageKind("app_mockup")).toBe("screens");
  });

  it("claims nothing for a type it does not know", () => {
    for (const type of ["auto", undefined, "something_new"]) {
      expect(pageKind(type)).toBe("unknown");
    }
    const kindsDrawn = COMPOSITIONS.unknown.flatMap((entry) => entry.primitives.map((p) => p.kind));
    expect(kindsDrawn.every((kind) => kind === "bar" || kind === "block")).toBe(true);
  });

  it("keeps every layout inside the sheet", () => {
    for (const family of Object.values(COMPOSITIONS)) {
      for (const { rect } of family.flatMap((entry) => entry.primitives)) {
        expect(rect.x).toBeGreaterThanOrEqual(0);
        expect(rect.x + rect.width).toBeLessThanOrEqual(1 + 1e-9);
      }
    }
  });
});

describe("outline", () => {
  const rect = { x: 0.1, y: 0.1, width: 0.3, height: 0.2 };

  it("trims strokes to a share of their length, ends included", () => {
    const outline = makeOutline("block", rect, REFERENCE_ASPECT);
    expect(trimOutline(outline, 0)).toEqual([]);
    expect(trimOutline(outline, 1)[0]).toEqual(outline.strokes[0]);
    const half = trimOutline(outline, 0.5).flat();
    expect(half.length).toBeGreaterThan(2);
    expect(half.length).toBeLessThan(outline.strokes[0]!.length + 1);
  });

  it("counts the lift between strokes into the way along an image's diagonals", () => {
    const outline = makeOutline("image", rect, REFERENCE_ASPECT);
    expect(outline.strokes).toHaveLength(3);
    expect(outlineLength(outline)).toBeGreaterThan(
      outlineLength({ ...outline, strokes: [outline.strokes[0]!] })
    );
  });

  it("breathes a chart's line with the pulse", () => {
    const still = makeOutline("chart", rect, REFERENCE_ASPECT, 0).strokes[1]!;
    const breathing = makeOutline("chart", rect, REFERENCE_ASPECT, 1).strokes[1]!;
    expect(breathing).not.toEqual(still);
    expect(breathing[0]!.x).toBe(still[0]!.x);
  });
});

describe("sheet", () => {
  it("takes 80% of a wide slot up to 960 px, shaped like the slot", () => {
    const wide = sheetSize({ width: 2400, height: 900 });
    expect(wide.width).toBe(960);
    const narrow = sheetSize({ width: 500, height: 900 });
    expect(narrow.width).toBeCloseTo(400);
    expect(narrow.width / narrow.height).toBeCloseTo(1.3);
    expect(sheetSize({ width: 0, height: 10 })).toEqual({ width: 0, height: 0 });
  });

  it("sits centred and a little high, and floats within a few pixels", () => {
    const rect = sheetRect({ width: 1000, height: 700 });
    expect(rect.x + rect.width / 2).toBeCloseTo(500);
    expect(rect.y + rect.height / 2).toBeCloseTo(334);
    const float = sheetFloat(12.3);
    expect(Math.abs(float.offset.width)).toBeLessThanOrEqual(1.2);
    expect(Math.abs(float.angle)).toBeLessThanOrEqual(0.0035);
  });
});
