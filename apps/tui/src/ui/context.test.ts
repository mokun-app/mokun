import { stripVTControlCharacters } from "node:util";

import { describe, expect, it } from "vitest";

import { contextReport, contextRows, contextShare } from "./context.js";

const measured = {
  contextTokens: 20_000,
  maxContextTokens: 100_000,
  contextUsageLevel: "normal",
  contextBreakdown: {
    totalTokens: 20_000,
    compactAtTokens: 80_000,
    parts: [
      { kind: "tools", tokens: 12_000, items: [{ key: "builtin", tokens: 12_000, count: 9 }] },
      { kind: "conversation", tokens: 8_000, items: [] }
    ]
  }
};
const plain = (rows: string[]) => rows.map(stripVTControlCharacters).join("\n");

describe("context", () => {
  it("does not call an unmeasured context empty", () => {
    const reopened = { contextTokens: 0, maxContextTokens: 100_000 };
    expect(contextShare(reopened)).toBeNull();
    expect(contextRows(reopened, 28, 20)).toEqual([]);
    expect(plain(contextReport(reopened, 60))).not.toContain("0%");
  });

  it("lists what fills it only where the column has room for all of it", () => {
    expect(plain(contextRows(measured, 28, 4))).toMatch(/20%\nTools +12k\nConversation +8\.0k$/);
    expect(contextRows(measured, 28, 3)).toHaveLength(2);
  });

  it("reports the parts in the desktop's words", () => {
    const text = plain(contextReport(measured, 60));
    expect(text).toContain("20k of 100k tokens · 20%");
    expect(text).toMatch(/Tools .*12k · 12%/);
    expect(text).not.toContain("builtin");
    expect(text).toMatch(/Free +80k · 80%/);
  });
});
