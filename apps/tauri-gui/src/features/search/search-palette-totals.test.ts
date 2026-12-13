import { describe, expect, it } from "vitest";
import type { SearchResult } from "./search-palette-model.js";
import { rememberTotals, tabCountLabel, tabCounts } from "./search-palette-totals.js";

const answer = (over: Partial<SearchResult> = {}): SearchResult => ({
  query: "to",
  chats: [],
  projects: [],
  artifacts: [],
  totals: { chat: 50, project: 2, artifact: 0 },
  totalsAtLeast: ["chat"],
  ...over
});
const { totals: _totals, ...unknownTotals } = answer();

describe("tab totals", () => {
  it("keeps the totals of the All answer while a kind tab is picked", () => {
    const memory = rememberTotals(null, { query: "to", scope: "all", kind: "all" }, answer());
    const afterTab = rememberTotals(
      memory,
      { query: "to", scope: "all", kind: "chat" },
      answer({ totals: { chat: 50 } })
    );
    expect(afterTab).toBe(memory);
    const counts = tabCounts(afterTab, "to", "all");
    expect(counts.chat).toEqual({ count: 50, atLeast: true });
    expect(counts.project).toEqual({ count: 2, atLeast: false });
    expect(counts.artifact).toEqual({ count: 0, atLeast: false });
    expect(tabCountLabel(counts.chat!)).toBe("50+");
    expect(tabCountLabel(counts.project!)).toBe("2");
  });

  it("knows no counts for another query or scope, or from an older runtime", () => {
    const memory = rememberTotals(null, { query: "to", scope: "all", kind: "all" }, answer());
    expect(tabCounts(memory, "tom", "all")).toEqual({});
    expect(tabCounts(memory, "to", "workspace")).toEqual({});
    const old = rememberTotals(memory, { query: "to", scope: "all", kind: "all" }, unknownTotals);
    expect(old).toBeNull();
    expect(tabCounts(old, "to", "all")).toEqual({});
  });
});
