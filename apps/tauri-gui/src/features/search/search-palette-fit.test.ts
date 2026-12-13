import { describe, expect, it } from "vitest";
import { chooseScopeFit } from "./search-palette-fit.js";

const base = { gap: 12, full: 330, selected: 230, icons: 120, tabs: 300 };

describe("chooseScopeFit", () => {
  it("keeps every label when the row is wide", () => {
    expect(chooseScopeFit({ ...base, available: 650 })).toBe("full");
  });

  it("keeps only the selected label when full does not fit", () => {
    expect(chooseScopeFit({ ...base, available: 560 })).toBe("selected");
  });

  it("falls to icons when even the selected form does not fit", () => {
    expect(chooseScopeFit({ ...base, available: 440 })).toBe("icons");
  });

  it("takes the boundary as fitting and ignores the gap without tabs", () => {
    expect(chooseScopeFit({ ...base, available: 642 })).toBe("full");
    expect(chooseScopeFit({ ...base, tabs: 0, available: 330 })).toBe("full");
  });
});
