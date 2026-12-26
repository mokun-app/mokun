import { describe, expect, it } from "vitest";

import { elementBoardRect } from "../whiteboard/whiteboard-geometry.js";
import { normalizeWhiteboardSpec } from "../whiteboard/whiteboard-spec.js";
import type { WhiteboardSpec } from "../whiteboard/whiteboard-spec-types.js";
import { locate } from "./commands.js";
import { planQuickConnect, quickConnect } from "./commands-quick-connect.js";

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

describe("side-dot quick connect", () => {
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
});
