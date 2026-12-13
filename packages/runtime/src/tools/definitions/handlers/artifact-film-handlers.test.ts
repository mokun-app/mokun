import { describe, expect, it } from "vitest";

import { parseAtSeconds, withFilmEvidence } from "./artifact-film-handlers.js";

describe("at_seconds", () => {
  it("takes numbers from an array or its JSON text, drops the rest, keeps eight", () => {
    expect(parseAtSeconds([0, 1.5, "2", -1, "x", null, 4])).toEqual([0, 1.5, 2, 4]);
    expect(parseAtSeconds("[0, 3, 6]")).toEqual([0, 3, 6]);
    expect(parseAtSeconds(2)).toEqual([2]);
    expect(parseAtSeconds(Array.from({ length: 12 }, (_, i) => i))).toHaveLength(8);
    expect(parseAtSeconds(undefined)).toEqual([]);
    expect(parseAtSeconds("soon")).toEqual([]);
  });
});

describe("film evidence", () => {
  it("leaves the verdict of a page that does not move untouched, without opening a browser", async () => {
    const result = { success: true, valid: true, path: "artifacts/site/index.html" };
    const page = {
      abs: "/nowhere/index.html",
      html: "<html></html>",
      outputType: "website" as const,
      workspaceRoot: "/nowhere"
    };
    expect(await withFilmEvidence(result, page, undefined)).toBe(JSON.stringify(result));
    expect(await withFilmEvidence(result, page, [])).toBe(JSON.stringify(result));
    expect(await withFilmEvidence(result, { ...page, outputType: undefined }, "soon")).toBe(
      JSON.stringify(result)
    );
  });
});
