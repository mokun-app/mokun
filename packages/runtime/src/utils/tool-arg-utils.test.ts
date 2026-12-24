import { describe, expect, it } from "vitest";
import {
  asStringArray,
  coerceFileContentArg,
  coerceJsonArray,
  coerceOptionalBoolean,
  pickStringArg
} from "./tool-arg-utils.js";

describe("tool-arg-utils", () => {
  it("pickStringArg prefers the first non-empty alias", () => {
    expect(pickStringArg({ path: "uploads/a.csv", file: "other.csv" }, ["file", "path"])).toBe(
      "other.csv"
    );
    expect(pickStringArg({ path: "uploads/a.csv" }, ["file", "path"])).toBe("uploads/a.csv");
    expect(pickStringArg({}, ["file", "path"])).toBeUndefined();
  });

  it("asStringArray accepts bare strings and stringified arrays", () => {
    expect(asStringArray("blue whale facts", 5)).toEqual(["blue whale facts"]);
    expect(asStringArray('["alpha","beta"]', 5)).toEqual(["alpha", "beta"]);
    expect(asStringArray(["alpha", "beta"], 5)).toEqual(["alpha", "beta"]);
    expect(asStringArray("", 5)).toEqual([]);
  });

  it("coerceJsonArray accepts stringified arrays", () => {
    expect(coerceJsonArray('[{"title":"a"}]')).toEqual([{ title: "a" }]);
    expect(coerceJsonArray([{ title: "a" }])).toEqual([{ title: "a" }]);
    expect(coerceJsonArray("not-json")).toEqual([]);
  });

  it("coerceOptionalBoolean accepts stringified booleans", () => {
    expect(coerceOptionalBoolean(true)).toBe(true);
    expect(coerceOptionalBoolean("true")).toBe(true);
    expect(coerceOptionalBoolean("false")).toBe(false);
    expect(coerceOptionalBoolean("False")).toBe(false);
    expect(coerceOptionalBoolean("TRUE")).toBe(true);
    expect(coerceOptionalBoolean(undefined)).toBeUndefined();
  });

  it("coerceFileContentArg stringifies objects and scalars", () => {
    expect(coerceFileContentArg("hello").content).toBe("hello");
    expect(coerceFileContentArg({ a: 1 }).content).toContain('"a": 1');
    expect(coerceFileContentArg({ a: 1 }).normalization).toBe("content_object_to_json_string");
    expect(coerceFileContentArg(7)).toEqual({
      content: "7",
      normalization: "content_scalar_to_string"
    });
    expect(coerceFileContentArg(null).content).toBeUndefined();
  });
});
