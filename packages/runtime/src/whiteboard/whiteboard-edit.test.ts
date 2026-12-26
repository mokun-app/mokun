import { describe, expect, it } from "vitest";

import { mergeWhiteboardSpec } from "./whiteboard-edit-merge.js";
import { applyWhiteboardOps } from "./whiteboard-ops.js";
import {
  normalizeWhiteboardSpec,
  WHITEBOARD_LIMITS,
  type WhiteboardSpec
} from "./whiteboard-spec.js";

function board(): WhiteboardSpec {
  return normalizeWhiteboardSpec({
    title: "Flow",
    frames: [
      {
        id: "f",
        name: "Steps",
        x: 0,
        y: 0,
        w: 800,
        h: 400,
        elements: [
          { id: "a", sticky: "Start", x: 20, y: 20 },
          { id: "b", sticky: "Middle", x: 260, y: 20 },
          { id: "c", sticky: "End", x: 500, y: 20 }
        ]
      }
    ]
  }).spec;
}

describe("connect is an upsert with patch semantics", () => {
  it("re-sending a free-ended connector with its id does not duplicate it", () => {
    const first = mergeWhiteboardSpec(board(), {
      connectors: [{ id: "cn1", from: "a", to: { x: 900, y: 40 } }]
    });
    const again = mergeWhiteboardSpec(first.spec, {
      connectors: [{ id: "cn1", from: "a", to: { x: 900, y: 40 } }]
    });
    expect(again.errors).toEqual([]);
    expect(again.spec.connectors?.map((item) => item.id)).toEqual(["cn1"]);
  });

  it("re-sending an id-less free-ended connector with the same ends updates it", () => {
    const first = mergeWhiteboardSpec(board(), {
      connectors: [{ from: "a", to: { x: 900, y: 40 } }]
    });
    const again = mergeWhiteboardSpec(first.spec, {
      connectors: [{ from: "a", to: { x: 900, y: 40 }, label: "out" }]
    });
    expect(again.spec.connectors).toHaveLength(1);
    expect(again.spec.connectors![0]!.labels).toEqual([{ text: "out", at: 0.5 }]);
  });

  it("changes ends by id and keeps what was not sent", () => {
    const start = applyWhiteboardOps(board(), [
      {
        op: "connect",
        id: "cn1",
        from: "a",
        to: "b",
        waypoints: [{ x: 300, y: 300 }],
        fromSide: "bottom",
        labels: [{ text: "go", at: 0.3 }],
        width: 4,
        dash: true
      }
    ]).spec;
    const moved = applyWhiteboardOps(start, [{ op: "connect", id: "cn1", from: "a", to: "c" }]);
    expect(moved.errors).toEqual([]);
    expect(moved.spec.connectors).toHaveLength(1);
    expect(moved.spec.connectors![0]).toMatchObject({
      id: "cn1",
      from: "a",
      to: "c",
      waypoints: [{ x: 300, y: 300 }],
      fromSide: "bottom",
      labels: [{ text: "go", at: 0.3 }],
      width: 4,
      dash: true
    });
  });

  it("relabels a connector without losing its bends", () => {
    const start = applyWhiteboardOps(board(), [
      { op: "connect", from: "a", to: "b", waypoints: [{ x: 100, y: 300 }], toSide: "left" }
    ]).spec;
    const relabeled = applyWhiteboardOps(start, [
      { op: "connect", from: "a", to: "b", label: "then" }
    ]);
    expect(relabeled.spec.connectors).toHaveLength(1);
    expect(relabeled.spec.connectors![0]).toMatchObject({
      waypoints: [{ x: 100, y: 300 }],
      toSide: "left",
      labels: [{ text: "then", at: 0.5 }]
    });
  });

  it("refuses to point one id at a pair another connector already joins", () => {
    const start = applyWhiteboardOps(board(), [
      { op: "connect", id: "x", from: "a", to: "b" },
      { op: "connect", id: "y", from: "a", to: "c" }
    ]).spec;
    const clash = applyWhiteboardOps(start, [{ op: "connect", id: "y", from: "a", to: "b" }]);
    expect(clash.errors.join(" ")).toContain('"x"');
    expect(clash.spec.connectors?.map((item) => `${item.id}:${item.to}`)).toEqual(["x:b", "y:c"]);
  });

  it("stops at the connector cap with an error", () => {
    const full = board();
    full.connectors = Array.from({ length: WHITEBOARD_LIMITS.connectors }, (_, index) => ({
      id: `k${index}`,
      fromPoint: { x: index, y: 0 },
      toPoint: { x: index, y: 50 },
      color: "#5f6b7a",
      style: "arrow" as const
    }));
    const result = applyWhiteboardOps(full, [{ op: "connect", from: "a", to: "b" }]);
    expect(result.spec.connectors).toHaveLength(WHITEBOARD_LIMITS.connectors);
    expect(result.errors.join(" ")).toContain(String(WHITEBOARD_LIMITS.connectors));
  });
});

describe("disconnect", () => {
  it("never deletes a free-ended connector for ends that do not resolve", () => {
    const start = mergeWhiteboardSpec(board(), {
      connectors: [{ id: "free", fromPoint: { x: 10, y: 10 }, toPoint: { x: 90, y: 90 } }]
    }).spec;
    const result = applyWhiteboardOps(start, [{ op: "disconnect", from: "ghost", to: "nowhere" }]);
    expect(result.errors).toHaveLength(1);
    expect(result.spec.connectors?.map((item) => item.id)).toEqual(["free"]);
    const merged = mergeWhiteboardSpec(start, {
      connectors: [{ from: "ghost", to: "nowhere", remove: true }]
    });
    expect(merged.errors).toHaveLength(1);
    expect(merged.spec.connectors?.map((item) => item.id)).toEqual(["free"]);
  });

  it("removes by id, by names, and reports an unknown id", () => {
    const start = applyWhiteboardOps(board(), [
      { op: "connect", id: "one", from: "a", to: "b" },
      { op: "connect", id: "two", from: "Steps", to: "c" }
    ]).spec;
    expect(
      applyWhiteboardOps(start, [{ op: "disconnect", id: "one" }]).spec.connectors?.map(
        (item) => item.id
      )
    ).toEqual(["two"]);
    expect(
      applyWhiteboardOps(start, [
        { op: "disconnect", from: "Steps", to: "End" }
      ]).spec.connectors?.map((item) => item.id)
    ).toEqual(["one"]);
    const missing = applyWhiteboardOps(start, [{ op: "disconnect", id: "nope" }]);
    expect(missing.errors).toHaveLength(1);
    expect(missing.spec.connectors).toHaveLength(2);
  });
});

describe("element ids are unique across the board", () => {
  it("renames a frame element whose id another frame already uses", () => {
    const { spec, dropped } = normalizeWhiteboardSpec({
      frames: [
        { id: "f1", elements: [{ id: "a", text: "One" }] },
        {
          id: "f2",
          elements: [
            { id: "a", text: "Two" },
            { id: "f1", text: "Clash" }
          ]
        }
      ],
      elements: [{ id: "a", sticky: "Three" }]
    });
    const ids = [...spec.frames.flatMap((frame) => frame.elements), ...(spec.elements ?? [])].map(
      (element) => element.id
    );
    expect(new Set([...ids, "f1", "f2"]).size).toBe(ids.length + 2);
    expect(ids[0]).toBe("a");
    expect(dropped.join(" ")).toContain("renamed");
  });

  it("add_frame never brings in an element id the board already has", () => {
    const result = applyWhiteboardOps(board(), [
      { op: "add_frame", id: "g", name: "More", elements: [{ id: "a", text: "Again" }] }
    ]);
    const ids = [...result.spec.frames.flatMap((frame) => frame.elements)].map(
      (element) => element.id
    );
    expect(new Set(ids).size).toBe(ids.length);
    const clash = applyWhiteboardOps(board(), [{ op: "add_frame", id: "a", name: "Clash" }]);
    expect(clash.errors.join(" ")).toContain('"a"');
    expect(clash.spec.frames).toHaveLength(1);
  });
});

describe("JSON-stringified nesting from local models", () => {
  it("merges stringified frames, elements, connectors, and a stringified point end", () => {
    const result = mergeWhiteboardSpec(board(), {
      frames: JSON.stringify([{ id: "f", elements: JSON.stringify([{ id: "d", sticky: "New" }]) }]),
      elements: JSON.stringify([{ id: "free", text: "Loose" }]),
      connectors: JSON.stringify([{ from: "a", to: '{"x":5,"y":5}' }])
    });
    expect(result.errors).toEqual([]);
    expect(result.spec.frames[0]!.elements.map((element) => element.id)).toContain("d");
    expect(result.spec.elements?.map((element) => element.id)).toEqual(["free"]);
    expect(result.spec.connectors?.[0]).toMatchObject({ from: "a", toPoint: { x: 5, y: 5 } });
  });

  it("applies ops with stringified points and boxes", () => {
    const result = applyWhiteboardOps(board(), [
      { op: "add", frame: "board", kind: "stroke", points: '[{"x":1,"y":2},{"x":3,"y":4}]' },
      { op: "update", id: "a", box: '{"x":44}' },
      { op: "connect", from: "b", to: '{"x":7,"y":8}' }
    ]);
    expect(result.errors).toEqual([]);
    expect(result.spec.elements?.[0]).toMatchObject({
      kind: "stroke",
      points: [
        { x: 1, y: 2 },
        { x: 3, y: 4 }
      ]
    });
    const a = result.spec.frames[0]!.elements[0]!;
    expect(a.kind !== "stroke" && a.box.x).toBe(44);
    expect(result.spec.connectors?.[0]).toMatchObject({ from: "b", toPoint: { x: 7, y: 8 } });
  });
});

describe("element sizes", () => {
  it("never stores a negative or zero size", () => {
    const result = applyWhiteboardOps(board(), [{ op: "update", id: "a", w: -300, h: 0 }]);
    const a = result.spec.frames[0]!.elements[0]!;
    expect(a.kind !== "stroke" && a.box.width).toBeGreaterThan(0);
    expect(a.kind !== "stroke" && a.box.height).toBeGreaterThan(0);
  });
});
