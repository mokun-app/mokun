import { describe, expect, it } from "vitest";

import { extractPathHints, sliceRepoContextMapForPaths } from "./sub-agent-parent-context.js";

describe("extractPathHints", () => {
  it("finds file paths in any script", () => {
    expect(
      extractPathHints("fix src/lib/auth.ts and 报告/数据.csv plus Документы/отчёт.md", [
        "extra.ts"
      ])
    ).toEqual(["src/lib/auth.ts", "报告/数据.csv", "Документы/отчёт.md", "extra.ts"]);
  });
});

describe("sliceRepoContextMapForPaths", () => {
  const map = ["src/Ünïcode.ts: a", "报告/数据.csv: b", "other/file.ts: c"].join("\n");

  it("keeps the lines that name a hinted path, case- and accent-insensitively", () => {
    expect(sliceRepoContextMapForPaths(map, ["src/unicode.ts"])).toBe("src/Ünïcode.ts: a");
    expect(sliceRepoContextMapForPaths(map, ["报告/数据.csv"])).toBe("报告/数据.csv: b");
  });

  it("cuts an overlong excerpt on a character boundary", () => {
    const long = "👨‍👩‍👧".repeat(60);
    const out = sliceRepoContextMapForPaths(long, [], 17) ?? "";
    expect(out.endsWith("…")).toBe(true);
    expect(out).not.toMatch(
      /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/
    );
  });
});
