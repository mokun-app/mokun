import { describe, expect, it } from "vitest";

import { formatA11ySnapshot } from "./a11y-snapshot.js";
import { runWithToolContextBudget } from "../../utils/tool-call-context.js";

const FAMILY = "👨‍👩‍👧";

function graphemes(text: string): string[] {
  return Array.from(
    new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text),
    (p) => p.segment
  );
}

describe("formatA11ySnapshot", () => {
  it("cuts a node name on a grapheme boundary", () => {
    const name = FAMILY.repeat(40);
    const text = formatA11ySnapshot({ role: "button", name });
    const shown = text.slice(text.indexOf('"') + 1, text.lastIndexOf('"'));
    expect(graphemes(shown).every((g) => g === FAMILY)).toBe(true);
    expect(shown.length).toBeLessThanOrEqual(80);
  });

  it("keeps a Latin name and value cut at 80 and 40", () => {
    const text = formatA11ySnapshot({
      role: "textbox",
      name: "n".repeat(100),
      value: "v".repeat(60)
    });
    expect(text).toBe(`textbox "${"n".repeat(80)}" =${"v".repeat(40)}`);
  });

  it("budgets by token cost, so a Japanese tree is cut at fewer characters than a Latin one", () => {
    const rows = (word: string) => Array.from({ length: 70 }, () => ({ role: "link", name: word }));
    const latin = formatA11ySnapshot({ role: "main", children: rows("x".repeat(60)) });
    const japanese = formatA11ySnapshot({
      role: "main",
      children: rows("請求書の確認".repeat(10))
    });
    expect(latin).toContain("a11y snapshot truncated");
    expect(japanese).toContain("a11y snapshot truncated");
    expect(japanese.length).toBeLessThan(latin.length * 0.6);
    expect(graphemes(japanese).includes("�")).toBe(false);
  });
});

describe("formatA11ySnapshot window scaling", () => {
  const tree = {
    role: "main",
    children: Array.from({ length: 300 }, (_, i) => ({ role: "link", name: `item ${i}` }))
  };
  const nodes = (budget: number | undefined) =>
    runWithToolContextBudget(budget, () => formatA11ySnapshot(tree))
      .split("\n")
      .filter((line) => line.includes("link")).length;

  it("keeps 80 nodes at the default window and scales with the live one", () => {
    expect(nodes(undefined)).toBe(79);
    expect(nodes(131_072)).toBe(159);
    expect(nodes(32_768)).toBe(39);
  });
});
