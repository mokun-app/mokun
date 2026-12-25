import { describe, expect, it } from "vitest";

import { parsePsTable, treeRssBytes } from "./process-tree-memory.js";

describe("process tree memory", () => {
  it("sums the RSS of a process and every descendant, not its siblings", () => {
    const rows = parsePsTable(
      [
        "  100     1   1000",
        "  101   100   2000",
        "  102   101    500",
        "  200     1   9000",
        "garbage"
      ].join("\n")
    );
    expect(rows).toHaveLength(4);
    expect(treeRssBytes(rows, 100)).toBe(3500 * 1024);
    expect(treeRssBytes(rows, 101)).toBe(2500 * 1024);
    expect(treeRssBytes(rows, 999)).toBe(0);
  });
});
