import { describe, expect, it } from "vitest";
import { isPathLike, planTableColumns, stripInlineMarkdown } from "./markdown-table-layout.js";

describe("markdown table layout (Swift TableBlock)", () => {
  it("strips inline markdown the way the Swift sampler does", () => {
    expect(stripInlineMarkdown(" **`09/2026`** ")).toBe("09/2026");
    expect(stripInlineMarkdown("[Docs](x)")).toBe("Docsx");
  });

  it("detects path-like cells", () => {
    expect(isPathLike("src/auth.ts")).toBe(true);
    expect(isPathLike("C:\\tmp")).toBe(true);
    expect(isPathLike("renderer.swift")).toBe(true);
    expect(isPathLike("2.762")).toBe(true);
    expect(isPathLike("a.b.c")).toBe(false);
    expect(isPathLike("has space.ts")).toBe(false);
    expect(isPathLike("342")).toBe(false);
    expect(isPathLike("")).toBe(false);
  });

  it("shares tracks equally, floored at the content need", () => {
    const plan = planTableColumns(
      ["File", "Why"],
      [
        ["src/a.ts", "entry point"],
        ["src/b.ts", "helpers"]
      ],
      14
    );
    expect(plan.path).toEqual([true, false]);
    expect(plan.widths[0]).toBe(220);
    expect(plan.widths[1]).toBe(128);
    // Path floor = measured mono width (8 × 7.56 + 28), not the 220 clamp.
    expect(plan.template).toBe("minmax(88.48px, 1fr) minmax(128px, 1fr)");
    expect(plan.naturalTotal).toBe(216.48);
  });

  it("fits the Swift 33 month table without scrolling (equal 210 pt tracks)", () => {
    const rows = Array.from({ length: 12 }, () => [
      "`10/2025`",
      "`3.412`",
      "`3.105`",
      "`1.652 → 1.959`"
    ]);
    const plan = planTableColumns(
      ["Monat", "Einnahmen", "Ausgaben", "Saldo (Start → Ende)"],
      rows,
      18
    );
    expect(plan.path).toEqual([true, true, true, false]);
    expect(plan.naturalTotal).toBeLessThanOrEqual(838);
    expect(plan.template.split(" minmax").length).toBe(4);
  });

  it("scales natural widths with the chat font size and clamps", () => {
    const long = "x".repeat(80);
    const plan = planTableColumns(["A"], [[long]], 18);
    expect(plan.widths[0]).toBe(420);
  });

  it("floors a lone path column at its measured width", () => {
    const plan = planTableColumns(["a/b"], [["c/d"]], 14);
    expect(plan.template).toBe("minmax(50.68px, 1fr)");
  });
});
