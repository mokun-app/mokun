import { describe, expect, it } from "vitest";

import {
  DEFAULT_PROJECT_LAYER_BUDGET_TOKENS,
  MIN_PROJECT_LAYER_BLOCK_TOKENS,
  remainingProjectLayerTokens,
  resolveProjectLayerBudgetTokens,
  renderProjectLayer
} from "./project-layer-renderer.js";

const block = (id: string, priority: number, words: number) => ({
  id,
  priority,
  text: `[${id.toUpperCase()}] ${Array.from({ length: words }, (_, i) => `word${i}`).join(" ")}`
});

describe("project layer renderer (§6.3/S2)", () => {
  it("keeps everything when under budget, in declared order", () => {
    const rendered = renderProjectLayer(
      [block("workplan", 1, 20), block("project-map", 2, 20), block("repo-context-map", 4, 20)],
      10_000
    );
    expect(rendered.blocks).toHaveLength(3);
    expect(rendered.blocks[0]).toContain("WORKPLAN");
    expect(rendered.dropped).toEqual([]);
  });

  it("drops the lowest-priority blocks first when over budget", () => {
    const rendered = renderProjectLayer(
      [
        block("acceptance-contract", 1, 200),
        block("repo-context-map", 5, 2_000),
        block("project-map", 2, 200)
      ],
      700
    );
    expect(rendered.blocks.join("\n")).toContain("ACCEPTANCE-CONTRACT");
    expect(rendered.blocks.join("\n")).toContain("PROJECT-MAP");
    expect(rendered.dropped).toContain("repo-context-map");
    expect(rendered.keptIds).not.toContain("repo-context-map");
    expect(rendered.keptIds).toHaveLength(rendered.blocks.length);
    expect(rendered.usedTokens).toBeLessThanOrEqual(700 + 240);
  });

  it("never drops priority ≤ 1 blocks — they truncate instead", () => {
    const rendered = renderProjectLayer(
      [block("greenfield-bootstrap", 0, 5_000), block("workplan", 1, 5_000)],
      500
    );
    expect(rendered.dropped).toEqual([]);
    expect(rendered.blocks).toHaveLength(2);
    expect(rendered.blocks[0]).toContain("GREENFIELD-BOOTSTRAP");
  });

  it("skips empty blocks entirely", () => {
    const rendered = renderProjectLayer([{ id: "empty", priority: 1, text: "  " }], 1_000);
    expect(rendered.blocks).toEqual([]);
    expect(rendered.keptIds).toEqual([]);
    expect(rendered.dropped).toEqual([]);
  });

  it("reports keptIds aligned with blocks so callers can key each slot", () => {
    const rendered = renderProjectLayer(
      [block("workplan", 1, 20), block("project-map", 2, 20), block("repo-context-map", 5, 20)],
      10_000
    );
    expect(rendered.keptIds).toEqual(["workplan", "project-map", "repo-context-map"]);
    rendered.keptIds.forEach((id, i) => {
      expect(rendered.blocks[i]).toContain(id.toUpperCase());
    });
  });

  it("reports the tokens a not-yet-declared block can still claim", () => {
    const declared = [block("workplan", 1, 100), block("project-map", 2, 100)];
    const remaining = remainingProjectLayerTokens(declared, 10_000);
    expect(remaining).toBeLessThan(10_000);
    expect(remaining).toBeGreaterThan(0);

    // A block built to that size survives the renderer intact.
    const sized = { id: "repo-context-map", priority: 5, text: "x ".repeat(remaining / 4) };
    const rendered = renderProjectLayer([...declared, sized], 10_000);
    expect(rendered.dropped).toEqual([]);
    expect(rendered.keptIds).toContain("repo-context-map");
  });

  it("ignores empty declared blocks when reporting remaining tokens", () => {
    const withBlank = remainingProjectLayerTokens(
      [block("workplan", 1, 50), { id: "blank", priority: 2, text: "   " }],
      5_000
    );
    expect(withBlank).toBe(remainingProjectLayerTokens([block("workplan", 1, 50)], 5_000));
  });

  it("floors at zero when declared blocks already exceed the budget", () => {
    expect(remainingProjectLayerTokens([block("workplan", 1, 5_000)], 100)).toBe(0);
    expect(MIN_PROJECT_LAYER_BLOCK_TOKENS).toBeGreaterThan(0);
  });

  it("omits empty blocks from keptIds and stays aligned with blocks", () => {
    const rendered = renderProjectLayer(
      [
        block("acceptance-contract", 1, 20),
        { id: "blank", priority: 2, text: "   " },
        block("project-map", 2, 20)
      ],
      10_000
    );
    expect(rendered.keptIds).toEqual(["acceptance-contract", "project-map"]);
    expect(rendered.keptIds).toHaveLength(rendered.blocks.length);
  });

  it("gives the on-disk plan stores a two-line pointer in every serving class", () => {
    const rendered = renderProjectLayer(
      [
        {
          id: "project-map",
          priority: 2,
          text: "## PROJECT MAP\nSee `.mokun/project-map.json`.\n**Exists (40):** `a.ts`, `b.ts`"
        },
        {
          id: "greenfield-bootstrap",
          priority: 0,
          text: "## GREENFIELD STACK BOOTSTRAP\nInferred stack: node.\nWrite package.json next."
        }
      ],
      10_000
    );
    expect(rendered.blocks.find((b) => b.includes("PROJECT MAP"))).toBe(
      "## PROJECT MAP\nSee `.mokun/project-map.json`."
    );
    expect(rendered.blocks.find((b) => b.includes("GREENFIELD"))).toContain(
      "Write package.json next."
    );
  });

  it("compacts the other derived blocks only when compactDerived is set", () => {
    const block = {
      id: "repo-context-map",
      priority: 5,
      text: "## REPO MAP\nTop files.\n`a.ts`\n`b.ts`"
    };
    expect(renderProjectLayer([block], 10_000).blocks[0]).toContain("`b.ts`");
    expect(renderProjectLayer([block], 10_000, { compactDerived: true }).blocks[0]).toBe(
      "## REPO MAP\nTop files."
    );
  });
});

describe("project layer budget", () => {
  it("is the default at the default window and when the budget is unknown", () => {
    expect(resolveProjectLayerBudgetTokens(65_536)).toBe(DEFAULT_PROJECT_LAYER_BUDGET_TOKENS);
    expect(resolveProjectLayerBudgetTokens(undefined)).toBe(DEFAULT_PROJECT_LAYER_BUDGET_TOKENS);
    expect(DEFAULT_PROJECT_LAYER_BUDGET_TOKENS).toBe(6_000);
  });

  it("scales with the live prompt budget within the shared clamp", () => {
    expect(resolveProjectLayerBudgetTokens(131_072)).toBe(12_000);
    expect(resolveProjectLayerBudgetTokens(32_768)).toBe(3_000);
    expect(resolveProjectLayerBudgetTokens(2_000_000)).toBe(24_000);
    expect(resolveProjectLayerBudgetTokens(4_096)).toBe(900);
  });
});
