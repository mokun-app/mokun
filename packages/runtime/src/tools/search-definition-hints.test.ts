import { describe, expect, it } from "vitest";

import { isSymbolLikeQuery, withDefinitionHints } from "./search-definition-hints.js";

describe("isSymbolLikeQuery", () => {
  it("accepts identifier-shaped queries", () => {
    for (const q of ["TurnStepSnapshot", "buildTurnCollapseSummary", "_private", "$scope"]) {
      expect(isSymbolLikeQuery(q)).toBe(true);
    }
  });

  it("rejects prose, punctuation and regexes", () => {
    for (const q of [
      "how does the rail work",
      "config.get(name)",
      "foo\\.(get|set)",
      "a", // too short to be worth an index lookup
      "src/**/*.ts"
    ]) {
      expect(isSymbolLikeQuery(q)).toBe(false);
    }
  });
});

describe("withDefinitionHints", () => {
  const hints = "Defined in:\n  src/a.ts:12 (class)";

  it("passes grep output through untouched when there are no hints", () => {
    expect(withDefinitionHints("src/a.ts:3: usage", "")).toBe("src/a.ts:3: usage");
  });

  it("puts definitions above the other matches", () => {
    const out = withDefinitionHints("src/b.ts:9: usage", hints);
    expect(out.indexOf("Defined in:")).toBeLessThan(out.indexOf("src/b.ts:9"));
    expect(out).toContain("Other matches:");
  });

  it("still reports definitions when grep found nothing else", () => {
    const out = withDefinitionHints("(no matches)", hints);
    expect(out).toContain("Defined in:");
    expect(out).toContain("(no other matches)");
  });
});
