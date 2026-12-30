import { describe, expect, it } from "vitest";
import { readTextMatches } from "./workspace-text-search.js";

describe("readTextMatches", () => {
  it("drops a line's indentation and moves its matches along", () => {
    const line = {
      line: 3,
      text: "\t  zoom(zoom)",
      ranges: [
        [3, 7],
        [8, 12]
      ]
    };
    const result = readTextMatches({
      files: [{ path: "src/zoom.ts", matches: [line, { line: "4" }] }, { path: 1 }],
      matchCount: 1,
      truncated: true
    });
    expect(result).toEqual({
      files: [
        {
          path: "src/zoom.ts",
          matches: [{ line: 3, text: "zoom(zoom)", positions: [0, 1, 2, 3, 5, 6, 7, 8] }]
        }
      ],
      matchCount: 1,
      truncated: true
    });
  });
});
