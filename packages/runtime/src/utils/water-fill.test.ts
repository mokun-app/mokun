import { describe, expect, it } from "vitest";

import { waterFillAllocations } from "./water-fill.js";

describe("waterFillAllocations", () => {
  it("meets small needs in full and gives their surplus to the large ones", () => {
    expect(waterFillAllocations([100, 5_000, 200], 1_000)).toEqual([100, 700, 200]);
  });

  it("splits evenly when every need exceeds the fair share", () => {
    expect(waterFillAllocations([9_000, 9_000, 9_000, 9_000], 2_000)).toEqual([500, 500, 500, 500]);
  });

  it("guarantees the floor (capped at the need) even past the pool", () => {
    expect(waterFillAllocations([50, 900, 900], 300, 200)).toEqual([50, 200, 200]);
  });

  it("returns grants in input order and never more than the need", () => {
    const grants = waterFillAllocations([3_000, 10, 3_000], 10_000);
    expect(grants).toEqual([3_000, 10, 3_000]);
  });
});
