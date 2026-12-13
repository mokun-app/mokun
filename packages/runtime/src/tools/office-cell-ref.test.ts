import { describe, expect, it } from "vitest";

import { formatA1CellRef } from "./office-table-normalize.js";

describe("formatA1CellRef", () => {
  it("formats 0-based coordinates as A1 addresses", () => {
    expect(formatA1CellRef(6, 1)).toBe("B7");
    expect(formatA1CellRef(0, 0)).toBe("A1");
    expect(formatA1CellRef(11, 26)).toBe("AA12");
    expect(formatA1CellRef(0, 16_383)).toBe("XFD1");
  });
});
