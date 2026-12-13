import { describe, expect, it } from "vitest";

import { DEFAULT_RRF_K, fuseRrfOrder, fuseRrfScores, sortByRrf } from "./hybrid-fusion.js";

describe("fuseRrf (M7)", () => {
  it("uses k=60 by default", () => {
    const scores = fuseRrfScores([["a"]]);
    expect(scores.get("a")).toBeCloseTo(1 / (DEFAULT_RRF_K + 0), 10);
  });

  it("merges two rankings without preferring raw score scales", () => {
    const order = fuseRrfOrder([
      ["lex1", "shared", "lex2"],
      ["sem1", "shared", "sem2"]
    ]);
    expect(order[0]).toBe("shared");
    expect(order).toContain("lex1");
    expect(order).toContain("sem1");
  });

  it("is scale-free across list length (top of a short list still scores)", () => {
    const short = fuseRrfScores([["only"]]);
    const long = fuseRrfScores([["only", "b", "c", "d"]]);
    expect(short.get("only")).toBeCloseTo(long.get("only")!, 10);
  });

  it("sortByRrf reorders candidates by fused score", () => {
    const items = [{ id: "a" }, { id: "b" }, { id: "c" }];
    const sorted = sortByRrf(items, (x) => x.id, [
      ["b", "a"],
      ["c", "b"]
    ]);
    expect(sorted.map((x) => x.id)[0]).toBe("b");
  });
});
