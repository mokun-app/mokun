import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CONTEXT_ITEM_KEYS,
  CONTEXT_PART_KINDS,
  readContextBreakdown
} from "../../domain/context-breakdown.js";
import { buildContextBreakdownView, PART_TINTS } from "./context-breakdown-view.js";

const k = (n: number): string => `${n / 1000}K`;
const breakdown = readContextBreakdown({
  totalTokens: 40_000,
  compactAtTokens: 100_000,
  parts: [
    {
      kind: "tools",
      tokens: 30_000,
      items: [
        { key: "builtin", tokens: 24_000, count: 41 },
        { key: "mcp:notes", tokens: 6_000, count: 9 }
      ]
    },
    {
      kind: "toolResults",
      tokens: 10_000,
      items: [
        { key: "tool:shell", tokens: 6_000, count: 9 },
        { key: "tool:read_file", tokens: 2_000, count: 5 },
        { key: "otherTools", tokens: 2_000, count: 3 }
      ]
    }
  ]
});

describe("buildContextBreakdownView", () => {
  it("derives metas, tints, percent of the window and the free share", () => {
    const view = buildContextBreakdownView(breakdown!, 200_000, 40_000, k);
    const [tools, results] = view.parts;
    expect(tools).toMatchObject({ label: "Tools", meta: "50 tools", tint: PART_TINTS.tools });
    expect(tools?.percentText).toBe("15%");
    expect(results?.meta).toBe("14 calls");
    expect(results?.items.map((item) => [item.label, item.meta])).toEqual([
      ["shell", "9×"],
      ["read_file", "5×"],
      ["3 more", null]
    ]);
    expect(tools?.items[0]).toMatchObject({ label: "Built-in", meta: "41" });
    expect(tools?.items[1]).toMatchObject({ label: "MCP · notes", meta: "9" });
    expect(tools?.items[0]?.share).toBeCloseTo(0.8);
    expect(view.free).toEqual({ tokensText: "160K", percentText: "80%" });
    expect(view.compactAtRatio).toBeCloseTo(0.5);
    expect(view.compactsAtText).toBe("Compacts at 100K");
    expect(view.leftText).toBe("60K left");
  });

  it("omits the tick when compaction is not inside the window and the free row when it is unknown", () => {
    expect(buildContextBreakdownView(breakdown!, 90_000, 40_000, k).compactAtRatio).toBeNull();
    const unknown = buildContextBreakdownView(breakdown!, null, null, k);
    expect(unknown.free).toBeNull();
    expect(unknown.parts[0]?.percentText).toBe("");
  });
});

describe("the contract's closed sets", () => {
  const contract = JSON.parse(
    readFileSync(
      new URL("../../../../../contracts/context-breakdown.json", import.meta.url),
      "utf8"
    )
  ) as { kinds: string[]; itemKeys: string[]; itemKeyPrefixes: string[] };
  const viewOf = (kind: string, keys: string[]) => {
    const items = keys.map((key) => ({ key, tokens: 1, count: 2 }));
    const wire = { totalTokens: 1, compactAtTokens: 0, parts: [{ kind, tokens: 1, items }] };
    return buildContextBreakdownView(readContextBreakdown(wire)!, null, null, k).parts[0]!;
  };

  it("words every kind, item key and prefix", () => {
    expect([...CONTEXT_PART_KINDS]).toEqual(contract.kinds);
    expect([...CONTEXT_ITEM_KEYS]).toEqual(contract.itemKeys);
    const unknown = viewOf("system", ["hologram"]).items[0]!.label;
    for (const kind of contract.kinds) {
      expect(viewOf(kind, []).label).not.toContain("contextBreakdown.");
    }
    const samples = contract.itemKeyPrefixes.map((prefix) => `${prefix}sample`);
    for (const item of viewOf("tools", [...contract.itemKeys, ...samples]).items) {
      expect(item.label, item.key).not.toContain("contextBreakdown.");
      expect(item.label, item.key).not.toBe(unknown);
      expect(item.label, item.key).not.toBe(item.key);
    }
  });

  it("keeps a newer runtime's key with a neutral label", () => {
    const labels = viewOf("tools", ["hologram", "mcp:"]).items.map((item) => item.label);
    expect(labels).toEqual(["Other", "Other"]);
  });
});
