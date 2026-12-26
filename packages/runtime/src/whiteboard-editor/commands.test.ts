import { describe, expect, it } from "vitest";

import { connectorLabelPoint, connectorLayout } from "../whiteboard/whiteboard-connector-route.js";
import { normalizeWhiteboardSpec } from "../whiteboard/whiteboard-spec.js";
import type { WhiteboardSpec } from "../whiteboard/whiteboard-spec-types.js";
import { deleteItems, duplicateItems, locate, moveItems, reorderItems } from "./commands.js";
import { insertItem } from "./commands-insert.js";
import { formatItems, hasMark, setText, toggleMark } from "./commands-format.js";
import {
  addComment,
  applyTemplate,
  commentMessage,
  frameAround,
  markSent,
  sendableComments,
  updateComment,
  vote,
  voteRanking
} from "./commands-board.js";
import { connect } from "./commands-connectors.js";
import { elementsInRect, hitTest } from "./hit-test.js";

function board(): WhiteboardSpec {
  return normalizeWhiteboardSpec({
    title: "Retro",
    frames: [
      {
        id: "a",
        name: "Went well",
        x: 0,
        y: 0,
        w: 400,
        h: 300,
        elements: [{ id: "s1", sticky: "Fast CI", x: 20, y: 60, w: 150, h: 150 }]
      },
      {
        id: "b",
        name: "Improve",
        x: 500,
        y: 0,
        w: 400,
        h: 300,
        elements: [{ id: "t1", text: "Flaky tests", x: 20, y: 20, w: 200, h: 40 }]
      }
    ],
    connectors: [{ id: "c1", from: "s1", to: "t1" }],
    comments: [
      {
        id: "m1",
        anchor: { elementId: "t1" },
        text: "which suite?",
        author: "user",
        createdAt: "2026-09-29T10:00:00.000Z"
      }
    ]
  }).spec;
}

describe("editor document operations", () => {
  it("hit-tests elements over frames and marquee-selects by overlap", () => {
    const spec = board();
    expect(hitTest(spec, { x: 60, y: 100 })).toEqual({ kind: "element", id: "s1", frameId: "a" });
    expect(hitTest(spec, { x: 300, y: 250 })).toEqual({ kind: "frame", id: "a" });
    // The default connector is curved: probe halfway along its own route.
    const route = connectorLayout(spec, spec.connectors![0]!)!;
    expect(hitTest(spec, connectorLabelPoint(route, 0.5))?.kind).toBe("connector");
    expect(hitTest(spec, { x: 450, y: 600 })).toBeNull();
    expect(elementsInRect(spec, { x: 0, y: 0, width: 900, height: 100 }).sort()).toEqual([
      "s1",
      "t1"
    ]);
  });

  it("moves an element into the frame it is dropped on", () => {
    const moved = moveItems(board(), ["s1"], 520, 0);
    const found = locate(moved, "s1")!;
    expect(found.owner.id).toBe("b");
    expect(found.element.kind !== "stroke" && found.element.box.x).toBe(40);
  });

  it("moving a frame carries its board-space strokes", () => {
    const spec = board();
    spec.frames[0]!.elements.push({
      id: "p1",
      kind: "stroke",
      points: [
        { x: 10, y: 10 },
        { x: 30, y: 30 }
      ],
      color: "#e0501a",
      width: 3
    });
    const moved = moveItems(spec, ["a"], 100, 50);
    const stroke = locate(moved, "p1")!.element;
    expect(stroke.kind === "stroke" && stroke.points[0]).toEqual({ x: 110, y: 60 });
    expect(moved.frames[0]!.box.x).toBe(100);
  });

  it("inserts outside every frame as a free board item (no frame is invented)", () => {
    const { spec, id } = insertItem(board(), {
      kind: "sticky",
      at: { x: 2000, y: 2000 },
      color: "#fcc2d7"
    });
    const found = locate(spec, id)!;
    expect(spec.frames).toHaveLength(2);
    expect(found.owner.id).toBe("");
    expect(found.element).toMatchObject({
      kind: "sticky",
      color: "#fcc2d7",
      box: { x: 2000, y: 2000 }
    });
    expect(hitTest(spec, { x: 2050, y: 2050 })).toEqual({ kind: "element", id, frameId: "" });
  });

  it("drags an item out of its frame (it becomes free) and back in (it joins)", () => {
    const out = moveItems(board(), ["s1"], 0, 600);
    expect(locate(out, "s1")!.owner.id).toBe("");
    expect(out.elements?.[0]).toMatchObject({ id: "s1", box: { x: 20, y: 660 } });
    const back = moveItems(out, ["s1"], 520, -600);
    expect(locate(back, "s1")!.owner.id).toBe("b");
    expect(back.elements).toBeUndefined();
  });

  it("creates a frame around selected items (Miro's Create frame)", () => {
    const free = insertItem(board(), { kind: "shape", shape: "diamond", at: { x: 1000, y: 1000 } });
    const framed = frameAround(free.spec, [free.id, "s1"]);
    const frame = framed.spec.frames.find((item) => item.id === framed.id)!;
    expect(frame.elements.map((element) => element.id).sort()).toEqual([free.id, "s1"].sort());
    expect(frame.box).toMatchObject({ x: -20, y: 20 });
    expect(locate(framed.spec, free.id)!.owner.id).toBe(framed.id);
  });

  it("deleting drops connectors, pins, and votes that pointed at it", () => {
    const spec = vote(board(), "t1", 1);
    const next = deleteItems(spec, ["t1"]);
    expect(locate(next, "t1")).toBeUndefined();
    expect(next.connectors).toBeUndefined();
    expect(next.comments).toBeUndefined();
    expect(next.votes).toBeUndefined();
  });

  it("duplicates next to the original and reorders paint order", () => {
    const { spec, ids } = duplicateItems(board(), ["s1"]);
    expect(ids).toHaveLength(1);
    const copy = locate(spec, ids[0]!)!.element;
    expect(copy.kind !== "stroke" && copy.box.x).toBe(44);
    const back = reorderItems(spec, [ids[0]!], false);
    expect(back.frames[0]!.elements[0]!.id).toBe(ids[0]);
  });

  it("keeps whole-text marks across a text edit and formats by kind", () => {
    let spec = toggleMark(board(), ["t1"], "bold");
    spec = setText(spec, "t1", "Flaky e2e tests");
    expect(hasMark(locate(spec, "t1")!.element, "bold")).toBe(true);
    spec = formatItems(spec, ["s1", "t1", "c1"], { color: "#1e88e5" });
    expect(locate(spec, "s1")!.element).toMatchObject({ color: "#1e88e5" });
    expect(locate(spec, "t1")!.element).toMatchObject({ color: "#1e88e5" });
    expect(spec.connectors?.[0]?.color).toBe("#1e88e5");
  });
});

describe("board operations", () => {
  it("builds one send message with target ids and marks it sent", () => {
    let spec = board();
    const added = addComment(spec, { x: 800, y: 500 });
    spec = updateComment(added.spec, added.id, { text: "add a timeline" });
    const message = commentMessage(spec)!;
    expect(message).toContain("[m1] on t1 (Text · “Flaky tests”): which suite?");
    expect(message).toContain(`[${added.id}] on board at (800, 500): add a timeline`);
    expect(message).toContain("resolve_comment");
    spec = markSent(
      spec,
      sendableComments(spec).map((comment) => comment.id)
    );
    expect(commentMessage(spec)).toBeUndefined();
  });

  it("connects once per pair and ranks votes", () => {
    const first = connect(board(), "t1", "s1");
    expect(first.id).toBeDefined();
    expect(connect(first.spec, "t1", "s1").id).toBe(first.id);
    const voted = vote(vote(vote(board(), "s1", 1), "s1", 1), "t1", 1);
    expect(voteRanking(voted).map((entry) => [entry.id, entry.votes])).toEqual([
      ["s1", 2],
      ["t1", 1]
    ]);
  });

  it("templates keep the board title and produce stickies", () => {
    const spec = applyTemplate({ ...board(), frames: [] }, "retro");
    expect(spec.title).toBe("Retro");
    expect(spec.frames.map((frame) => frame.name)).toEqual(["Went well", "To improve", "Actions"]);
    expect(spec.frames[0]!.elements.some((element) => element.kind === "sticky")).toBe(true);
  });
});
