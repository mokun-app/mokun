import { describe, expect, it } from "vitest";
import { asRecord, isRecord } from "./is-record.js";

describe("isRecord", () => {
  it("accepts plain objects only", () => {
    expect(isRecord({ a: 1 })).toBe(true);
    expect(isRecord([])).toBe(false);
    expect(isRecord(null)).toBe(false);
    expect(isRecord("x")).toBe(false);
  });
});

describe("asRecord", () => {
  it("returns the same object or undefined", () => {
    const value = { a: 1 };
    expect(asRecord(value)).toBe(value);
    expect(asRecord([1])).toBeUndefined();
    expect(asRecord(null)).toBeUndefined();
  });
});
