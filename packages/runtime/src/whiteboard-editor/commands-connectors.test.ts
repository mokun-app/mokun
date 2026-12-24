import { describe, expect, it } from "vitest";

import { elementBoardRect } from "../whiteboard/whiteboard-geometry.js";
import { normalizeWhiteboardSpec } from "../whiteboard/whiteboard-spec.js";
import type { WhiteboardSpec } from "../whiteboard/whiteboard-spec-types.js";
import { duplicateItems, insertStroke, locate, moveItems } from "./commands.js";
import { formatItems, setText } from "./commands-format.js";
import {
  connect,
  duplicateWithConnectors,
  planQuickConnect,
  quickConnect,
  rewireConnector
} from "./commands-connectors.js";
import { finishLink, linkTarget, type LinkDrag } from "./pointer-link.js";

function board(): WhiteboardSpec {
  return normalizeWhiteboardSpec({
    title: "Flow",
    frames: [
      {
        id: "f",
        name: "Flow",
        x: 0,
        y: 0,
        w: 900,
        h: 500,
        elements: [
          { id: "a", sticky: "Start", color: "pink", x: 40, y: 40, w: 160, h: 160 },
          { id: "b", shape: "diamond", text: "Ship?", x: 400, y: 40, w: 160, h: 120 },
          { id: "c", shape: "rect", x: 400, y: 300, w: 160, h: 100 }
        ]
      }
    ],
    connectors: [{ id: "c1", from: "a", to: "b" }]
  }).spec;
}

describe("connector commands", () => {
  it("drawing a pair a derived flow already joins takes that flow over", () => {
    const spec = board();
    spec.connectors![0]!.derived = true;
    const drawn = connect(spec, "a", "b");
    expect(drawn.id).toBe("c1");
    expect(drawn.spec.connectors).toHaveLength(1);
    expect(drawn.spec.connectors![0]!.derived).toBeUndefined();
  });

  it("rewiring or restyling a derived flow makes it the user's", () => {
    const spec = board();
    spec.connectors![0]!.derived = true;
    spec.connectors![0]!.anchor = "#go";
    const moved = rewireConnector(spec, "c1", "from", "c", undefined);
    expect(moved.connectors![0]!.derived).toBeUndefined();
    expect(moved.connectors![0]!.anchor).toBeUndefined();
    const styled = formatItems(spec, ["c1"], { color: "#cc0000" });
    expect(styled.connectors![0]!.derived).toBeUndefined();
  });

  it("a side-dot click with nothing on that side creates a blank connected copy (free when outside the frame)", () => {
    const result = quickConnect(board(), "a", "bottom");
    expect(result.created).toBe(true);
    const found = locate(result.spec, result.id!)!;
    expect(found.element).toMatchObject({ kind: "sticky", color: "#fcc2d7", content: "" });
    expect(elementBoardRect(found.owner, found.element).y).toBeGreaterThan(200);
    expect(result.spec.connectors?.find((item) => item.id === result.connectorId)).toMatchObject({
      from: "a",
      to: result.id
    });
    const left = quickConnect(board(), "a", "left");
    expect(locate(left.spec, left.id!)!.owner.id).toBe("");
    expect(left.spec.frames[0]!.box.x).toBe(0);
  });

  it("a side-dot click toward a neighbor connects to it instead (Miro)", () => {
    const plan = planQuickConnect(board(), "b", "bottom");
    expect(plan).toEqual({ kind: "connect", targetId: "c" });
    const result = quickConnect(board(), "b", "bottom");
    expect(result).toMatchObject({ created: false, id: "c" });
    expect(result.spec.connectors?.some((item) => item.from === "b" && item.to === "c")).toBe(true);
  });

  it("a second click on the same dot adds another copy instead of re-selecting the first arrow", () => {
    const first = quickConnect(board(), "a", "bottom");
    const second = quickConnect(first.spec, "a", "bottom");
    expect(second.created).toBe(true);
    expect(second.id).not.toBe(first.id);
    expect(second.spec.connectors?.filter((item) => item.from === "a")).toHaveLength(3);
    // Joined neighbors (either direction) are passed over: b is joined, so the dot links c, then creates.
    expect(planQuickConnect(board(), "a", "right")).toEqual({ kind: "connect", targetId: "c" });
    expect(planQuickConnect(quickConnect(board(), "a", "right").spec, "a", "right")?.kind).toBe(
      "create"
    );
    const reversed = normalizeWhiteboardSpec({
      ...board(),
      connectors: [
        { id: "c1", from: "b", to: "a" },
        { id: "c2", from: "c", to: "a" }
      ]
    }).spec;
    expect(planQuickConnect(reversed, "a", "right")?.kind).toBe("create");
  });

  it("slides a created copy past what already sits on that side", () => {
    const plan = planQuickConnect(board(), "c", "right");
    expect(plan?.kind === "create" && plan.rect).toMatchObject({ x: 640, y: 300 });
    // Starts before the source's right edge, so it blocks the spot without being "the neighbor on the right".
    const spec = normalizeWhiteboardSpec({
      ...board(),
      elements: [{ id: "blocker", sticky: "x", x: 540, y: 320, w: 160, h: 100 }]
    }).spec;
    const moved = planQuickConnect(spec, "c", "right");
    expect(moved?.kind).toBe("create");
    expect(moved?.kind === "create" && moved.rect.y).not.toBe(300);
  });

  it("draws standalone lines: free ends at board points, attached ends follow items", () => {
    const free = connect(board(), { x: 10, y: 600 }, { x: 300, y: 650 });
    expect(free.spec.connectors?.find((item) => item.id === free.id)).toMatchObject({
      fromPoint: { x: 10, y: 600 },
      toPoint: { x: 300, y: 650 }
    });
    const half = connect(board(), "a", { x: 300, y: 650 }, { fromSide: "bottom" });
    const connector = half.spec.connectors!.find((item) => item.id === half.id)!;
    expect(connector).toMatchObject({ from: "a", fromSide: "bottom", toPoint: { x: 300, y: 650 } });
    expect(connector.to).toBeUndefined();
  });

  it("re-attaches one end or frees it, and refuses a self-loop or a duplicate pair", () => {
    const spec = board();
    const moved = rewireConnector(spec, "c1", "to", "c", "top");
    expect(moved.connectors?.[0]).toMatchObject({ from: "a", to: "c", toSide: "top" });
    const freed = rewireConnector(spec, "c1", "to", { x: 700, y: 600 }, "top");
    expect(freed.connectors?.[0]).toMatchObject({ from: "a", toPoint: { x: 700, y: 600 } });
    expect(freed.connectors?.[0]?.toSide).toBeUndefined();
    expect(rewireConnector(spec, "c1", "to", "a", undefined)).toBe(spec);
    const both = normalizeWhiteboardSpec({
      ...spec,
      connectors: [...spec.connectors!, { id: "c2", from: "a", to: "c" }]
    }).spec;
    expect(rewireConnector(both, "c1", "to", "c", undefined)).toBe(both);
  });

  it("bend points travel when every end of the line moves, and stay when an end is anchored", () => {
    const bent = normalizeWhiteboardSpec({
      ...board(),
      connectors: [
        { id: "c1", from: "a", to: "b", waypoints: [{ x: 300, y: 450 }] },
        {
          id: "free",
          fromPoint: { x: 0, y: 600 },
          toPoint: { x: 200, y: 600 },
          waypoints: [{ x: 100, y: 700 }]
        }
      ]
    }).spec;
    const together = moveItems(bent, ["a", "b", "c1"], 10, 20);
    expect(together.connectors!.find((item) => item.id === "c1")!.waypoints).toEqual([
      { x: 310, y: 470 }
    ]);
    const frame = moveItems(bent, ["f"], 10, 20);
    expect(frame.connectors!.find((item) => item.id === "c1")!.waypoints).toEqual([
      { x: 310, y: 470 }
    ]);
    const one = moveItems(bent, ["a"], 10, 20);
    expect(one.connectors!.find((item) => item.id === "c1")!.waypoints).toEqual([
      { x: 300, y: 450 }
    ]);
    const line = moveItems(bent, ["free"], 10, 20);
    expect(line.connectors!.find((item) => item.id === "free")).toMatchObject({
      fromPoint: { x: 10, y: 620 },
      waypoints: [{ x: 110, y: 720 }]
    });
  });

  it("⌘D on a lone attached line selects nothing that does not exist", () => {
    const copy = duplicateWithConnectors(board(), ["c1"]);
    for (const id of copy.ids)
      expect(
        copy.spec.connectors?.some((item) => item.id === id) || locate(copy.spec, id)
      ).toBeTruthy();
  });

  it("duplicating a frame with its own item selected copies the item once", () => {
    const copy = duplicateItems(board(), ["f", "a"]);
    expect(copy.spec.frames).toHaveLength(2);
    expect(copy.spec.frames[0]!.elements).toHaveLength(3);
    expect(copy.spec.frames[1]!.elements).toHaveLength(3);
  });

  it("a long pen stroke keeps its whole shape", () => {
    const points = Array.from({ length: 700 }, (_, index) => ({ x: index * 2, y: 0 }));
    const { spec, id } = insertStroke(board(), points, "#000000");
    const stroke = locate(spec, id)!.element;
    expect(stroke.kind === "stroke" && stroke.points.at(-1)).toEqual({ x: 1398, y: 0 });
    expect(stroke.kind === "stroke" && stroke.points.length).toBeLessThanOrEqual(400);
  });

  it("moving a line moves its free ends only", () => {
    const half = connect(board(), "a", { x: 300, y: 650 });
    const moved = moveItems(half.spec, [half.id!], 10, 20);
    expect(moved.connectors!.find((item) => item.id === half.id)).toMatchObject({
      from: "a",
      toPoint: { x: 310, y: 670 }
    });
    expect(moveItems(board(), ["c1"], 10, 20)).toEqual(board());
  });
});

describe("connector gestures", () => {
  it("snaps to the side anchor under the pointer, just outside the edge too", () => {
    expect(linkTarget(board(), { x: 480, y: 330 }, 1)).toEqual({ id: "c" });
    expect(linkTarget(board(), { x: 480, y: 292 }, 1)).toEqual({ id: "c", side: "top" });
    expect(linkTarget(board(), { x: 480, y: 330 }, 1, "c")).toBeUndefined();
  });

  const drag = (
    from: string | { x: number; y: number },
    patch: Partial<Extract<LinkDrag, { kind: "link" }>>
  ): LinkDrag => ({
    kind: "link",
    from,
    fromSide: undefined,
    viaDot: false,
    start: { x: 0, y: 0 },
    moved: true,
    target: undefined,
    end: { x: 0, y: 0 },
    ...patch
  });

  it("a dot click creates; a drop on an item connects without pinning the obvious sides; a drop on empty board leaves a free end", () => {
    const click = finishLink(
      board(),
      drag("a", { fromSide: "bottom", viaDot: true, moved: false }),
      1
    );
    expect(click?.editId).toBe(click?.selection[0]);
    const drop = finishLink(
      board(),
      drag("b", { fromSide: "bottom", target: { id: "c", side: "top" } }),
      1
    )!;
    const connector = drop.spec.connectors!.find((item) => item.id === drop.selection[0])!;
    expect(connector).toMatchObject({ from: "b", to: "c" });
    expect(connector.fromSide).toBeUndefined();
    expect(connector.toSide).toBeUndefined();
    const loose = finishLink(board(), drag("c", { end: { x: 800, y: 480 } }), 1)!;
    expect(loose.spec.connectors!.find((item) => item.id === loose.selection[0])).toMatchObject({
      from: "c",
      toPoint: { x: 800, y: 480 }
    });
    const tiny = finishLink(board(), drag({ x: 5, y: 5 }, { end: { x: 8, y: 8 } }), 1);
    expect(tiny).toBeUndefined();
  });

  it("a jittery dot click still creates; a dot drag dropped on empty board ends in a connected copy there", () => {
    const jitter = finishLink(
      board(),
      drag("a", {
        fromSide: "bottom",
        viaDot: true,
        start: { x: 120, y: 218 },
        end: { x: 125, y: 221 }
      }),
      1
    )!;
    expect(jitter.editId).toBe(jitter.selection[0]);
    expect(
      jitter.spec.connectors?.some((item) => item.from === "a" && item.to === jitter.editId)
    ).toBe(true);
    const drop = finishLink(
      board(),
      drag("a", {
        fromSide: "bottom",
        viaDot: true,
        start: { x: 120, y: 218 },
        end: { x: 120, y: 700 }
      }),
      1
    )!;
    const copy = locate(drop.spec, drop.editId!)!;
    const rect = elementBoardRect(copy.owner, copy.element);
    expect(rect.x + rect.width / 2).toBeCloseTo(120, 3);
    expect(rect.y + rect.height / 2).toBeCloseTo(700, 3);
    expect(drop.spec.connectors?.some((item) => item.from === "a" && item.to === drop.editId)).toBe(
      true
    );
    // ⌘ keeps the end free.
    const free = finishLink(
      board(),
      drag("a", {
        fromSide: "bottom",
        viaDot: true,
        start: { x: 120, y: 218 },
        end: { x: 120, y: 700 },
        free: true
      }),
      1
    )!;
    expect(free.spec.connectors!.find((item) => item.id === free.selection[0])).toMatchObject({
      from: "a",
      toPoint: { x: 120, y: 700 }
    });
  });

  it("an arrow dropped back on its own item draws nothing", () => {
    expect(
      finishLink(board(), drag("a", { start: { x: 60, y: 60 }, end: { x: 150, y: 150 } }), 1)
    ).toBeUndefined();
  });
});

describe("shape and connector formatting", () => {
  it("switches a shape's outline, border, and text ink; lines stay lines", () => {
    const spec = formatItems(board(), ["b"], {
      shapeKind: "hexagon",
      stroke: "#1e88e5",
      strokeWidth: 4,
      textColor: "#e0501a",
      fontSize: 22
    });
    expect(locate(spec, "b")!.element).toMatchObject({
      shape: "hexagon",
      stroke: "#1e88e5",
      strokeWidth: 4,
      textColor: "#e0501a",
      fontSize: 22
    });
  });

  it("writes connector defaults as omissions", () => {
    let spec = formatItems(board(), ["c1"], {
      connectorShape: "elbow",
      connectorStyle: "both",
      connectorWidth: 4,
      connectorDash: true
    });
    expect(spec.connectors![0]).toMatchObject({
      shape: "elbow",
      style: "both",
      width: 4,
      dash: true
    });
    spec = formatItems(spec, ["c1"], {
      connectorShape: "curved",
      connectorWidth: 2,
      connectorDash: false
    });
    expect(spec.connectors![0]!.shape).toBeUndefined();
    expect(spec.connectors![0]!.width).toBeUndefined();
    expect(spec.connectors![0]!.dash).toBeUndefined();
  });

  it("types into a shape", () => {
    const spec = setText(board(), "c", "Deploy");
    expect(locate(spec, "c")!.element).toMatchObject({ content: "Deploy" });
  });
});
