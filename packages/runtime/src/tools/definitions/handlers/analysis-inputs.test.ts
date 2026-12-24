import { writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { splitAnalysisRef } from "./analysis-inputs.js";

describe("splitAnalysisRef sheet names", () => {
  it.each([
    ["Item #2", "Item #2"],
    ["'Item #2'", "Item #2"],
    ['Bob\'s 100% "x"', 'Bob\'s 100% "x"']
  ])("selects the whole sheet %s", (written, sheet) => {
    const root = makeTempDirSync("mokun-analysis-ref-");
    writeFileSync(path.join(root, "plan #1.xlsx"), "x");
    expect(splitAnalysisRef(`plan #1.xlsx#${written}`, { workspaceRoot: root })).toEqual({
      file: "plan #1.xlsx",
      anchor: { kind: "range", sheet, range: "A:XFD" }
    });
  });
});
