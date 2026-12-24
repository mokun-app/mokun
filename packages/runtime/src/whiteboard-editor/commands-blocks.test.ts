import { describe, expect, it } from "vitest";

import { elementBoardRect } from "../whiteboard/whiteboard-geometry.js";
import { normalizeWhiteboardSpec } from "../whiteboard/whiteboard-spec.js";
import type { WhiteboardSpec } from "../whiteboard/whiteboard-spec-types.js";
import { deleteItems, locate } from "./commands.js";
import {
  addMindChild,
  addMindRoot,
  addMindSibling,
  addTableColumn,
  addTableRow,
  cellAt,
  fitMindText,
  mindQuickAdd,
  mindSubtree,
  relayoutMindMaps,
  patchCard,
  react,
  removeTableRow,
  setCell
} from "./commands-blocks.js";
import {
  insertShapeOnConnector,
  moveConnectorLabel,
  setConnectorLabel
} from "./commands-connectors.js";
import { findMatches } from "./search.js";

function board(): WhiteboardSpec {
  return normalizeWhiteboardSpec({
    title: "Blocks",
    elements: [
      {
        id: "t",
        table: [
          ["Goal", "Owner"],
          ["Ship", "Ana"]
        ],
        header: true,
        x: 0,
        y: 0,
        w: 320,
        h: 88
      },
      { id: "k", card: "Release v2", assignee: "Ana Lee", due: "2026-10-03", x: 400, y: 0 },
      { id: "s", sticky: "Start", x: 0, y: 300, w: 100, h: 100 },
      { id: "e", sticky: "End", x: 500, y: 300, w: 100, h: 100 }
    ],
    connectors: [{ id: "line", from: "s", to: "e", label: "then" }]
  }).spec;
}

describe("tables and cards", () => {
  it("edits cells and grows by a row or column", () => {
    let spec = setCell(board(), "t", 1, 1, "Ben");
    spec = addTableRow(spec, "t");
    spec = addTableColumn(spec, "t");
    const table = locate(spec, "t")!.element;
    expect(table.kind === "table" && table.rows).toEqual([
      ["Goal", "Owner", ""],
      ["Ship", "Ben", ""],
      ["", "", ""]
    ]);
    expect(table.kind === "table" && table.box).toMatchObject({ width: 480, height: 132 });
    const shrunk = locate(removeTableRow(spec, "t"), "t")!.element;
    expect(shrunk.kind === "table" && shrunk.rows).toHaveLength(2);
    expect(cellAt(spec, "t", { x: 170, y: 50 })).toEqual({ row: 1, col: 1 });
  });

  it("patches card fields; an empty string clears", () => {
    const spec = patchCard(board(), "k", { assignee: "", due: "2026-11-01", text: "Notes" });
    expect(locate(spec, "k")!.element).toMatchObject({
      kind: "card",
      title: "Release v2",
      due: "2026-11-01",
      text: "Notes"
    });
    expect(locate(spec, "k")!.element).not.toHaveProperty("assignee");
  });

  it("counts reactions and drops them at zero", () => {
    let spec = react(board(), ["s", "e"], "🎉", 1);
    spec = react(spec, ["s"], "🎉", 1);
    expect(spec.reactions).toEqual({ s: { "🎉": 2 }, e: { "🎉": 1 } });
    spec = react(spec, ["e"], "🎉", -1);
    expect(spec.reactions).toEqual({ s: { "🎉": 2 } });
  });
});

describe("mind maps", () => {
  it("adds children and siblings with branch colors and lays the branch out to the right", () => {
    const root = addMindRoot(board(), { x: 1000, y: 1000 });
    const first = addMindChild(root.spec, root.id);
    const second = addMindSibling(first.spec, first.id!);
    const spec = second.spec;
    expect(mindSubtree(spec, root.id).sort()).toEqual([first.id, second.id].sort());
    const rootRect = elementBoardRect(locate(spec, root.id)!.owner, locate(spec, root.id)!.element);
    const a = elementBoardRect(locate(spec, first.id!)!.owner, locate(spec, first.id!)!.element);
    const b = elementBoardRect(locate(spec, second.id!)!.owner, locate(spec, second.id!)!.element);
    expect(a.x).toBeGreaterThan(rootRect.x + rootRect.width);
    expect(b.y).toBeGreaterThan(a.y);
    expect((a.y + b.y + b.height) / 2).toBeCloseTo(rootRect.y + rootRect.height / 2, 0);
    const colors = spec
      .connectors!.filter((item) => item.from === root.id)
      .map((item) => item.color);
    expect(new Set(colors).size).toBe(2);
  });

  const rect = (spec: WhiteboardSpec, id: string) =>
    elementBoardRect(locate(spec, id)!.owner, locate(spec, id)!.element);
  const typed = (spec: WhiteboardSpec, id: string, text: string): WhiteboardSpec => {
    const next = structuredClone(spec);
    const element = locate(next, id)!.element;
    if (element.kind === "shape") element.content = text;
    return fitMindText(next, id);
  };

  it("balances first-level branches left and right; a sibling lands next to its node", () => {
    const start = addMindRoot(board(), { x: 2000, y: 2000 });
    const root = start.id;
    let spec = start.spec;
    const branches: string[] = [];
    for (let index = 0; index < 4; index += 1) {
      const next = addMindChild(spec, root);
      spec = next.spec;
      branches.push(next.id!);
    }
    const center = rect(spec, root).x + rect(spec, root).width / 2;
    const sides = branches.map((id) => (rect(spec, id).x > center ? "right" : "left"));
    expect(sides.filter((side) => side === "left")).toHaveLength(2);
    // Enter on the first right branch: the new sibling sits directly below it, same side.
    const first = branches[sides.indexOf("right")]!;
    const sibling = addMindSibling(spec, first);
    const below = rect(sibling.spec, sibling.id!);
    expect(below.x).toBe(rect(sibling.spec, first).x);
    const rightYs = [...branches, sibling.id!]
      .filter((id) => rect(sibling.spec, id).x > center)
      .map((id) => rect(sibling.spec, id).y)
      .sort((a, b) => a - b);
    expect(rightYs.indexOf(below.y)).toBe(rightYs.indexOf(rect(sibling.spec, first).y) + 1);
  });

  it("the side dot is Miro's +: outward adds a child, below adds a sibling, the root takes that side", () => {
    const root = addMindRoot(board(), { x: 2000, y: 2000 });
    const left = mindQuickAdd(root.spec, root.id, "left");
    expect(rect(left.spec, left.id!).x).toBeLessThan(rect(left.spec, root.id).x);
    const child = mindQuickAdd(left.spec, left.id!, "left");
    expect(mindSubtree(child.spec, left.id!)).toEqual([child.id]);
    const sibling = mindQuickAdd(child.spec, left.id!, "bottom");
    expect(mindSubtree(sibling.spec, root.id)).toContain(sibling.id);
    expect(rect(sibling.spec, sibling.id!).y).toBeGreaterThan(rect(sibling.spec, left.id!).y);
    // Not a mind node: the dot keeps its connector behavior.
    expect(mindQuickAdd(board(), "s", "right").id).toBeUndefined();
  });

  it("a node grows to its text and the map moves to make room; deleting closes the gap", () => {
    const start = addMindRoot(board(), { x: 2000, y: 2000 });
    const root = start.id;
    const a = addMindChild(start.spec, root);
    const b = addMindChild(a.spec, a.id!);
    const spec = typed(b.spec, a.id!, "A much longer first-level label");
    expect(rect(spec, a.id!).width).toBeGreaterThan(200);
    expect(rect(spec, b.id!).x).toBeGreaterThan(rect(spec, a.id!).x + rect(spec, a.id!).width);
    const root2 = typed(spec, root, "Root");
    expect(locate(root2, root)!.element).toMatchObject({ textColor: "#ffffff", content: "Root" });

    const c = addMindSibling(spec, b.id!);
    const beforeDelete = rect(c.spec, c.id!).y;
    const after = relayoutMindMaps(c.spec, deleteItems(c.spec, [b.id!]), [b.id!]);
    expect(rect(after, c.id!).y).not.toBe(beforeDelete);
    expect(rect(after, c.id!).y + rect(after, c.id!).height / 2).toBeCloseTo(
      rect(after, a.id!).y + rect(after, a.id!).height / 2,
      0
    );
  });
});

describe("connector extras", () => {
  it("reads a legacy label, adds, moves, and removes labels", () => {
    let spec = board();
    expect(spec.connectors![0]!.labels).toEqual([{ text: "then", at: 0.5 }]);
    spec = setConnectorLabel(spec, "line", "later", undefined, 0.8);
    spec = moveConnectorLabel(spec, "line", 0, 0.25);
    expect(spec.connectors![0]!.labels).toEqual([
      { text: "then", at: 0.25 },
      { text: "later", at: 0.8 }
    ]);
    spec = setConnectorLabel(spec, "line", "", 0);
    expect(spec.connectors![0]!.labels).toEqual([{ text: "later", at: 0.8 }]);
  });

  it("inserts a shape on a line, splitting it in two", () => {
    const result = insertShapeOnConnector(board(), "line");
    const lines = result.spec.connectors!;
    expect(lines).toHaveLength(2);
    expect(lines.find((item) => item.from === "s")).toMatchObject({
      to: result.id,
      style: "line",
      labels: [{ text: "then" }]
    });
    expect(lines.find((item) => item.to === "e")).toMatchObject({
      from: result.id,
      style: "arrow"
    });
  });

  it("finds text across kinds in reading order", () => {
    expect(findMatches(board(), "ana")).toEqual(["t", "k"]);
    expect(findMatches(board(), "then")).toEqual(["line"]);
    expect(findMatches(board(), "  ")).toEqual([]);
  });
});
