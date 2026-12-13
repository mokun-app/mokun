import { describe, expect, it } from "vitest";
import { readTextRuns, runsOf, sameRuns, textRunEdits } from "./design-text-runs.js";

describe("text runs", () => {
  it("reads only a non-empty array of strings", () => {
    expect(readTextRuns(["Hello ", "world"])).toEqual(["Hello ", "world"]);
    expect(readTextRuns([])).toBeUndefined();
    expect(readTextRuns(["a", 2])).toBeUndefined();
    expect(readTextRuns("a")).toBeUndefined();
    expect(runsOf({ runs: ["a"], text: "x" })).toEqual(["a"]);
    expect(runsOf(null)).toBeUndefined();
  });

  it("compares runs by content and order", () => {
    expect(sameRuns(["a", "b"], ["a", "b"])).toBe(true);
    expect(sameRuns(["a", "b"], ["b", "a"])).toBe(false);
    expect(sameRuns(["a"], ["a", ""])).toBe(false);
  });

  it("pairs every run with its new text so the structure can be checked", () => {
    expect(textRunEdits(["Ship ", "fast"], ["Ship ", "faster"])).toEqual([
      { from: "Ship ", to: "Ship " },
      { from: "fast", to: "faster" }
    ]);
  });

  it("sends the joined text as one pair when runs were merged or split", () => {
    expect(textRunEdits(["Ship ", "fast"], ["Ship fast!"])).toEqual([
      { from: "Ship fast", to: "Ship fast!" }
    ]);
  });

  it("writes nothing while the runs are unchanged", () => {
    expect(textRunEdits(["a", "b"], ["a", "b"])).toBeNull();
  });
});
