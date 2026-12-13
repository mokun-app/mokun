import { describe, expect, it } from "vitest";
import { labeledRowFits } from "./use-element-width.js";

describe("labeledRowFits", () => {
  it("treats an unmeasured row as fitting", () => {
    expect(labeledRowFits(["Open in Canvas", "Copy path"], null)).toBe(true);
  });

  it("drops to icons once the estimated labeled width exceeds the row", () => {
    const labels = ["Open", "Reveal", "Copy path"];
    expect(labeledRowFits(labels, 400)).toBe(true);
    expect(labeledRowFits(labels, 150)).toBe(false);
  });
});
