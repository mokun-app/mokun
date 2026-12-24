import { describe, expect, it } from "vitest";

import { elementBoardRect } from "../whiteboard/whiteboard-geometry.js";
import { normalizeWhiteboardSpec } from "../whiteboard/whiteboard-spec.js";
import type { WhiteboardSpec } from "../whiteboard/whiteboard-spec-types.js";
import { deleteItems, locate, moveItems } from "./commands.js";
import {
  alignItems,
  distributeItems,
  groupItems,
  rotateItem,
  scaleItems,
  selectionUnits,
  setLocked,
  ungroupItems,
  unlockedIds
} from "./commands-arrange.js";
import { duplicateWithConnectors } from "./commands-connectors.js";

function board(): WhiteboardSpec {
  return normalizeWhiteboardSpec({
    title: "Arrange",
    elements: [
      { id: "a", sticky: "A", x: 0, y: 0, w: 100, h: 100 },
      { id: "b", sticky: "B", x: 300, y: 40, w: 100, h: 60 },
      { id: "c", sticky: "C", x: 900, y: 10, w: 100, h: 100 }
    ],
    connectors: [{ id: "ab", from: "a", to: "b" }]
  }).spec;
}

const rect = (spec: WhiteboardSpec, id: string) => {
  const found = locate(spec, id)!;
  return elementBoardRect(found.owner, found.element);
};

describe("arrange", () => {
  it("aligns edges and centers to the selection bounds", () => {
    const top = alignItems(board(), ["a", "b", "c"], "top");
    expect(["a", "b", "c"].map((id) => rect(top, id).y)).toEqual([0, 0, 0]);
    const right = alignItems(board(), ["a", "b"], "right");
    expect(rect(right, "a").x + 100).toBe(400);
    const middle = alignItems(board(), ["a", "b"], "middle");
    expect(rect(middle, "b").y + 30).toBe(50);
  });

  it("distributes with equal gaps, keeping the outermost items", () => {
    const spec = distributeItems(board(), ["a", "b", "c"], "x");
    expect(rect(spec, "a").x).toBe(0);
    expect(rect(spec, "c").x).toBe(900);
    expect(rect(spec, "b").x).toBe(450);
  });

  it("scales several items as one box, fonts by the smaller factor", () => {
    const spec = scaleItems(
      board(),
      ["a", "b"],
      { x: 0, y: 0, width: 400, height: 100 },
      { x: 0, y: 0, width: 800, height: 200 }
    );
    expect(rect(spec, "b")).toEqual({ x: 600, y: 80, width: 200, height: 120 });
    const sticky = locate(spec, "a")!.element;
    expect(sticky.kind === "sticky" && sticky.fontSize).toBe(36);
  });

  it("rotates and normalizes the angle; upright drops the field", () => {
    const turned = rotateItem(board(), "a", -90);
    expect(locate(turned, "a")!.element.rotation).toBe(270);
    expect(locate(rotateItem(turned, "a", 360), "a")!.element.rotation).toBeUndefined();
  });

  it("groups select together and ungroup dissolves the whole group", () => {
    const { spec, group } = groupItems(board(), ["a", "b"]);
    expect(group).toBeDefined();
    expect(selectionUnits(spec, ["a"]).sort()).toEqual(["a", "b"]);
    const loose = ungroupItems(spec, ["b"]);
    expect(selectionUnits(loose, ["a"])).toEqual(["a"]);
  });

  it("locked items stay put and survive delete", () => {
    const spec = setLocked(board(), ["a"], true);
    expect(unlockedIds(spec, ["a", "b"])).toEqual(["b"]);
    expect(moveItems(spec, ["a"], 10, 10)).toBe(spec);
    expect(locate(deleteItems(spec, ["a", "b"]), "a")).toBeDefined();
    expect(locate(deleteItems(spec, ["a", "b"]), "b")).toBeUndefined();
  });

  it("duplicates copy the line between copied items and remap groups", () => {
    const grouped = groupItems(board(), ["a", "b"]).spec;
    const result = duplicateWithConnectors(grouped, ["a", "b"]);
    const copies = result.ids.filter((id) => locate(result.spec, id));
    expect(copies).toHaveLength(2);
    const line = result.spec.connectors!.find(
      (item) => item.from === copies[0] && item.to === copies[1]
    );
    expect(line).toBeDefined();
    const groups = new Set(copies.map((id) => locate(result.spec, id)!.element.group));
    expect(groups.size).toBe(1);
    expect(groups.has(locate(grouped, "a")!.element.group)).toBe(false);
  });
});

describe("links, fonts, and the grid", () => {
  it("normalizes link addresses to https only", async () => {
    const { normalizeHref } = await import("./commands-format.js");
    expect(normalizeHref("mokun.app/docs")).toBe("https://mokun.app/docs");
    expect(normalizeHref(" https://x.dev ")).toBe("https://x.dev");
    expect(normalizeHref("http://x.dev")).toBeUndefined();
    expect(normalizeHref("javascript:alert(1)")).toBeUndefined();
    expect(normalizeHref("")).toBeUndefined();
  });

  it("links and unlinks whole texts, keeping other marks", async () => {
    const { linkOf, setLink, toggleMark } = await import("./commands-format.js");
    let spec = toggleMark(board(), ["a"], "bold");
    spec = setLink(spec, ["a", "b"], "https://mokun.app");
    expect(linkOf(locate(spec, "a")!.element)).toBe("https://mokun.app");
    expect(linkOf(locate(spec, "b")!.element)).toBe("https://mokun.app");
    spec = setLink(spec, ["a"], undefined);
    expect(linkOf(locate(spec, "a")!.element)).toBeUndefined();
    const content = locate(spec, "a")!.element;
    expect(
      content.kind === "sticky" && typeof content.content === "object" && content.content.marks
    ).toEqual([{ start: 0, end: 1, mark: "bold" }]);
  });

  it("sets and clears a face on stickies and shape text", async () => {
    const { formatItems } = await import("./commands-format.js");
    let spec = formatItems(board(), ["a"], { font: "serif" });
    expect(locate(spec, "a")!.element).toMatchObject({ font: "serif" });
    spec = formatItems(spec, ["a"], { font: null });
    expect(locate(spec, "a")!.element).not.toHaveProperty("font");
  });

  it("snaps moves, resizes, and points to the 24 px grid", async () => {
    const { GRID_SIZE, snapBoxToGrid, snapMove, snapPointToGrid } = await import("./snap.js");
    expect(GRID_SIZE).toBe(24);
    const moved = snapMove(board(), ["b"], 13, 5, 1, true);
    expect(rect(board(), "b").x + moved.dx).toBe(312);
    expect(rect(board(), "b").y + moved.dy).toBe(48);
    expect(snapBoxToGrid({ x: 0, y: 0, width: 101, height: 61 }, "se")).toEqual({
      x: 0,
      y: 0,
      width: 96,
      height: 72
    });
    expect(snapPointToGrid({ x: 37, y: -13 })).toEqual({ x: 48, y: -24 });
  });
});
