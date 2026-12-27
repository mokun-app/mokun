import { describe, expect, it } from "vitest";
import { readContextBreakdown } from "./context-breakdown.js";

const wire = {
  totalTokens: 1000,
  compactAtTokens: 8000,
  parts: [
    {
      kind: "tools",
      tokens: 600,
      items: [
        { key: "builtin", tokens: 400, count: 12 },
        { key: "mcp:notes", tokens: 200, count: 3 },
        { key: "futureKey", tokens: 5 }
      ]
    },
    { kind: "hologram", tokens: 50, items: [] },
    { kind: "conversation", tokens: 400, items: [{ key: "user", tokens: 400, count: 4 }] }
  ]
};

describe("readContextBreakdown", () => {
  it("keeps parts and items in wire order, skips unknown kinds and keeps unknown keys", () => {
    const parsed = readContextBreakdown(wire);
    expect(parsed?.parts.map((part) => part.kind)).toEqual(["tools", "conversation"]);
    expect(parsed?.parts[0]?.items).toEqual([
      { key: "builtin", tokens: 400, count: 12 },
      { key: "mcp:notes", tokens: 200, count: 3 },
      { key: "futureKey", tokens: 5 }
    ]);
    expect(parsed?.compactAtTokens).toBe(8000);
  });

  it("answers null for a cleared or malformed value without throwing", () => {
    for (const bad of [null, undefined, 3, "x", [], {}, { totalTokens: 1, parts: [] }]) {
      expect(readContextBreakdown(bad)).toBeNull();
    }
    const odd = readContextBreakdown({
      totalTokens: 10,
      compactAtTokens: 20,
      parts: [null, { kind: "tools", tokens: -4 }, { kind: "system", tokens: 10, items: "no" }]
    });
    expect(odd?.parts).toEqual([{ kind: "system", tokens: 10, items: [] }]);
  });
});
