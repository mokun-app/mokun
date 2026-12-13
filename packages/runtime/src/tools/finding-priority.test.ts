import { describe, expect, it } from "vitest";
import {
  formatFindingLine,
  formatFindingsPreview,
  prioritizeFindings,
  selectPrioritizedFindings,
  severityRank
} from "./finding-priority.js";

describe("finding-priority", () => {
  it("ranks error before warning before info", () => {
    expect(severityRank("error")).toBeLessThan(severityRank("warning"));
    expect(severityRank("warning")).toBeLessThan(severityRank("info"));
  });

  it("puts error findings first while preserving relative order within a severity", () => {
    const ranked = prioritizeFindings([
      { severity: "warning", rule: "w1", file: "a.ts" },
      { severity: "error", rule: "e1", file: "god.ts" },
      { severity: "info", rule: "i1", file: "b.ts" },
      { severity: "error", rule: "e2", file: "secret.ts" },
      { severity: "warning", rule: "w2", file: "c.ts" }
    ]);
    expect(ranked.map((f) => f.rule)).toEqual(["e1", "e2", "w1", "w2", "i1"]);
  });

  it("selectPrioritizedFindings keeps errors under a small budget", () => {
    const selected = selectPrioritizedFindings(
      [
        { severity: "warning", rule: "god-file", message: "405 lines", file: "a.ts" },
        { severity: "warning", rule: "unsafe-html-injection", message: "xss", file: "b.ts" },
        {
          severity: "error",
          rule: "god-file",
          message: "File has 920 lines — likely too large for a single module.",
          file: "js/utils/AssetGenerator.js"
        }
      ],
      2
    );
    expect(selected).toHaveLength(2);
    expect(selected[0]?.severity).toBe("error");
    expect(selected[0]?.file).toBe("js/utils/AssetGenerator.js");
  });

  it("formatFindingsPreview surfaces the error line first", () => {
    const preview = formatFindingsPreview(
      [
        { severity: "warning", rule: "god-file", message: "405 lines", file: "CanvasRenderer.js" },
        {
          severity: "error",
          rule: "god-file",
          message: "File has 920 lines — likely too large for a single module.",
          file: "js/utils/AssetGenerator.js"
        }
      ],
      { limit: 1 }
    );
    expect(preview).toContain("[error]");
    expect(preview).toContain("AssetGenerator.js");
    expect(preview).not.toContain("CanvasRenderer");
  });

  it("formatFindingLine includes file and line when present", () => {
    expect(
      formatFindingLine({
        severity: "error",
        rule: "no-eval",
        file: "src/a.ts",
        line: 12,
        message: "eval()"
      })
    ).toBe("[error] no-eval (src/a.ts:12): eval()");
  });
});
