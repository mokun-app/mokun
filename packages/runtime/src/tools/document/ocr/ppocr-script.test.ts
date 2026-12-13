import { describe, expect, it } from "vitest";

import {
  DETECTABLE_SCRIPTS,
  SCRIPT_SAMPLE_BOXES,
  SCRIPT_SWITCH_MARGIN,
  pickScript,
  sampleBoxes,
  type ScriptScore
} from "./ppocr-script.js";

const scores = (
  latin: number,
  ...others: Array<[ScriptScore["script"], number]>
): ScriptScore[] => [
  { script: "latin", score: latin },
  ...others.map(([script, score]) => ({ script, score }))
];

describe("pickScript", () => {
  it("keeps Latin when the other recognizers read Latin text about as well", () => {
    expect(pickScript(scores(0.992, ["greek", 0.999], ["arabic", 0.991]))).toBe("latin");
    expect(pickScript(scores(0.976, ["korean", 0.993]))).toBe("latin");
  });

  it("switches to the best challenger once it clears the margin", () => {
    expect(pickScript(scores(0.283, ["eslav", 0.98], ["greek", 0.6], ["chinese", 0.2]))).toBe(
      "eslav"
    );
    expect(pickScript(scores(0.0, ["thai", 0.95], ["hindi", 0.1]))).toBe("thai");
  });

  it("needs the full margin, not just a lead", () => {
    const latin = 0.9;
    expect(pickScript(scores(latin, ["greek", latin + SCRIPT_SWITCH_MARGIN - 0.001]))).toBe(
      "latin"
    );
    expect(pickScript(scores(latin, ["greek", latin + SCRIPT_SWITCH_MARGIN + 1e-9]))).toBe("greek");
  });

  it("prefers a strong reading over a garbled one among the challengers", () => {
    expect(pickScript(scores(0.25, ["arabic", 0.78], ["korean", 0.97]))).toBe("korean");
  });

  it("falls back to Latin without candidates", () => {
    expect(pickScript([])).toBe("latin");
  });
});

describe("sampleBoxes", () => {
  it("takes the largest boxes by area, capped", () => {
    const boxes = Array.from({ length: 9 }, (_, i) => ({ w: 10 + i, h: 10 }));
    const sample = sampleBoxes(boxes);
    expect(sample).toHaveLength(SCRIPT_SAMPLE_BOXES);
    expect(sample[0]).toEqual({ w: 18, h: 10 });
    expect(sample.map((b) => b.w * b.h)).toEqual(
      [...sample.map((b) => b.w * b.h)].sort((a, b) => b - a)
    );
  });

  it("does not reorder or consume its input", () => {
    const boxes = [
      { w: 5, h: 5 },
      { w: 50, h: 5 }
    ];
    expect(sampleBoxes(boxes)[0]).toEqual({ w: 50, h: 5 });
    expect(boxes[0]).toEqual({ w: 5, h: 5 });
  });
});

describe("DETECTABLE_SCRIPTS", () => {
  it("starts with the Latin prior and leaves the English-only model to hints", () => {
    expect(DETECTABLE_SCRIPTS[0]).toBe("latin");
    expect(DETECTABLE_SCRIPTS).not.toContain("english");
  });
});
