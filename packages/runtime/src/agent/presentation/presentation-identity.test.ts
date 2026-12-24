import { describe, expect, it } from "vitest";
import {
  reuseFilesChangedSummary,
  shallowEqualPresentationRecord
} from "./presentation-identity.js";
import type { TurnFilesChangedSummary } from "../../contracts/presentation-types.js";

function summary(additions: number): TurnFilesChangedSummary {
  return {
    files: [{ path: "src/a.ts", displayName: "a.ts", additions, deletions: 1 }],
    totalAdditions: additions,
    totalDeletions: 1
  };
}

describe("reuseFilesChangedSummary", () => {
  it("returns the previous object when the per-file counts are equal", () => {
    const previous = summary(3);
    expect(reuseFilesChangedSummary(previous, summary(3))).toBe(previous);
  });

  it("returns the rebuilt summary when counts differ or one side is missing", () => {
    const previous = summary(3);
    const next = summary(4);
    expect(reuseFilesChangedSummary(previous, next)).toBe(next);
    expect(reuseFilesChangedSummary(undefined, next)).toBe(next);
    expect(reuseFilesChangedSummary(previous, undefined)).toBeUndefined();
  });
});

describe("shallowEqualPresentationRecord", () => {
  it("compares own keys by identity and primitive arrays element-wise", () => {
    expect(shallowEqualPresentationRecord({ a: 1, b: ["x"] }, { a: 1, b: ["x"] })).toBe(true);
    expect(shallowEqualPresentationRecord({ a: 1 }, { a: 1, b: undefined })).toBe(false);
    expect(shallowEqualPresentationRecord({ a: { n: 1 } }, { a: { n: 1 } })).toBe(false);
  });
});
