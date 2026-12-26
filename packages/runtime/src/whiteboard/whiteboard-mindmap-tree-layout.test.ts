import { describe, expect, it } from "vitest";

import { layoutMindTree } from "./whiteboard-mindmap-tree-layout.js";

describe("mind tree layout", () => {
  it("fills the right side first and reads the left bottom → top (clockwise)", () => {
    const leaf = (id: string) => ({ id, width: 100, height: 40, children: [] });
    const placements = layoutMindTree(
      { id: "r", width: 200, height: 60, children: ["a", "b", "c", "d"].map(leaf) },
      { x: 0, y: 0 }
    );
    expect(["a", "b"].map((id) => placements.get(id)!.side)).toEqual(["right", "right"]);
    expect(["c", "d"].map((id) => placements.get(id)!.side)).toEqual(["left", "left"]);
    expect(placements.get("a")!.y).toBeLessThan(placements.get("b")!.y);
    expect(placements.get("d")!.y).toBeLessThan(placements.get("c")!.y);
  });
});
