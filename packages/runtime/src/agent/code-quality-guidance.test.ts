import { describe, expect, it } from "vitest";
import { shouldRunProjectVerify, shouldRunQualityScan } from "./code-quality-guidance.js";

describe("code quality guidance", () => {
  it("triggers quality scan for multi-file edits", () => {
    expect(shouldRunQualityScan(0)).toBe(false);
    expect(shouldRunQualityScan(1)).toBe(false);
    expect(shouldRunQualityScan(2)).toBe(true);
    expect(shouldRunQualityScan(5)).toBe(true);
  });

  it("triggers project verify for multi-file or web edits", () => {
    expect(shouldRunProjectVerify(2)).toBe(true);
    expect(shouldRunProjectVerify(1, 1)).toBe(true);
    expect(shouldRunProjectVerify(1, 0)).toBe(false);
  });
});
