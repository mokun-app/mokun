import { describe, expect, it } from "vitest";
import { asRecord, asRecordOrEmpty, asScalarString, isRecord } from "./unknown-record.js";

describe("unknown-record", () => {
  it("accepts plain objects only", () => {
    expect(isRecord({ a: 1 })).toBe(true);
    expect(isRecord(Object.create(null))).toBe(true);
    expect(isRecord([])).toBe(false);
    expect(isRecord(null)).toBe(false);
    expect(isRecord(undefined)).toBe(false);
    expect(isRecord("x")).toBe(false);
    expect(isRecord(0)).toBe(false);
  });

  it("returns the same object or undefined", () => {
    const value = { a: 1 };
    expect(asRecord(value)).toBe(value);
    expect(asRecord([1])).toBeUndefined();
    expect(asRecord(null)).toBeUndefined();
  });

  it("falls back to an empty object for non-records", () => {
    const value = { a: 1 };
    expect(asRecordOrEmpty(value)).toBe(value);
    expect(asRecordOrEmpty([1])).toEqual({});
    expect(asRecordOrEmpty(null)).toEqual({});
    expect(asRecordOrEmpty("x")).toEqual({});
  });

  it("renders scalars as text and everything else as the fallback", () => {
    expect(asScalarString("abc")).toBe("abc");
    expect(asScalarString(42)).toBe("42");
    expect(asScalarString(false)).toBe("false");
    expect(asScalarString(undefined, "none")).toBe("none");
    expect(asScalarString(null)).toBe("");
    expect(asScalarString({ id: 1 }, "x")).toBe("x");
    expect(asScalarString(["a", "b"], "x")).toBe("x");
  });
});
