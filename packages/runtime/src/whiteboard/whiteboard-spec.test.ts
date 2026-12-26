import { describe, expect, it } from "vitest";

import {
  normalizeWhiteboardSpec,
  WHITEBOARD_LIMITS,
  whiteboardSpecRelPath,
  type WhiteboardSpec
} from "./whiteboard-spec.js";
import { mergeWhiteboardSpec } from "./whiteboard-edit-merge.js";

describe("normalizeWhiteboardSpec", () => {
  it("accepts a JSON-string spec (coerceArtifactSpec class)", () => {
    const { spec } = normalizeWhiteboardSpec(
      JSON.stringify({
        title: "Board",
        frames: [
          { id: "f1", name: "Poster", box: { x: 40, y: 20, width: 600, height: 400 }, elements: [] }
        ]
      })
    );
    expect(spec.title).toBe("Board");
    expect(spec.frames).toHaveLength(1);
    expect(spec.frames[0]!.box.x).toBe(40);
  });

  it("flows frames without a box into rows that never overlap", () => {
    const { spec } = normalizeWhiteboardSpec({
      frames: [
        { id: "a" },
        { id: "b", elements: [{ text: "wide", x: 600, y: 40, w: 300, h: 60 }] },
        { id: "c", elements: Array.from({ length: 12 }, (_, index) => ({ text: `row ${index}` })) },
        { id: "d" }
      ]
    });
    const [a, b, c, d] = spec.frames.map((frame) => frame.box);
    expect(a).toMatchObject({ x: 40, y: 40, width: 720, height: 400 });
    // b sits beside a and grew to hold the item placed past its default width.
    expect(b!.x).toBeGreaterThanOrEqual(a!.x + a!.width);
    expect(b!.y).toBe(a!.y);
    expect(b!.width).toBeGreaterThan(720);
    // c no longer fits the 2400px row: it wraps below the row's tallest frame; d joins it.
    expect(c!.x).toBe(40);
    expect(c!.y).toBeGreaterThanOrEqual(Math.max(a!.y + a!.height, b!.y + b!.height));
    expect(d!.y).toBe(c!.y);
    expect(d!.x).toBeGreaterThanOrEqual(c!.x + c!.width);
  });

  it("drops illegal colors and javascript: hrefs", () => {
    const { spec } = normalizeWhiteboardSpec({
      frames: [
        {
          id: "f",
          elements: [
            {
              kind: "text",
              box: { x: 0, y: 0, width: 100, height: 40 },
              content: "hi",
              fontSize: 16,
              color: "rgb(255,0,0)"
            },
            {
              kind: "text",
              box: { x: 0, y: 60, width: 100, height: 40 },
              content: {
                text: "link",
                marks: [{ start: 0, end: 4, mark: "link", href: "javascript:alert(1)" }]
              },
              fontSize: 16,
              color: "#00a3a1"
            }
          ]
        }
      ]
    });
    expect(spec.frames[0]!.elements[0]).toMatchObject({ color: "#1a1a1a" });
    const withLink = spec.frames[0]!.elements[1];
    if (withLink?.kind !== "text" || typeof withLink.content !== "object") {
      throw new Error("expected text element");
    }
    expect(withLink.color).toBe("#00a3a1");
    expect(withLink.content.marks).toBeUndefined();
  });

  it("keeps https link marks", () => {
    const { spec } = normalizeWhiteboardSpec({
      frames: [
        {
          id: "f",
          elements: [
            {
              kind: "text",
              box: { x: 0, y: 0, width: 100, height: 40 },
              content: {
                text: "docs",
                marks: [{ start: 0, end: 4, mark: "link", href: "https://example.com" }]
              },
              fontSize: 16,
              color: "#111111"
            }
          ]
        }
      ]
    });
    const element = spec.frames[0]!.elements[0]!;
    if (element.kind !== "text" || typeof element.content !== "object")
      throw new Error("bad shape");
    expect(element.content.marks?.[0]?.href).toBe("https://example.com");
  });

  it("ignores a legacy sections array: a spec without frames has none", () => {
    const { spec } = normalizeWhiteboardSpec({
      title: "Old draft",
      sections: [{ title: "Hero", copy: "Welcome" }]
    });
    expect(spec.frames).toEqual([]);
  });

  it("clamps coordinates, fontSize and text length, and never cuts a board's frames", () => {
    const frames = Array.from({ length: WHITEBOARD_LIMITS.frames + 2 }, (_, index) => ({
      id: `f${index}`,
      elements: []
    }));
    const { spec, dropped } = normalizeWhiteboardSpec({
      frames: [
        {
          id: "big",
          elements: [
            {
              kind: "text",
              box: { x: -9e9, y: 0, width: 100, height: 40 },
              content: "x".repeat(20_000),
              fontSize: 999,
              color: "#101010"
            }
          ]
        },
        ...frames
      ]
    });
    expect(spec.frames).toHaveLength(WHITEBOARD_LIMITS.frames + 3);
    expect(dropped).toEqual([expect.stringContaining("text cut to 8000 of 20000 characters")]);
    const element = spec.frames[0]!.elements[0]!;
    if (element.kind !== "text") throw new Error("expected text");
    expect(element.box.x).toBe(WHITEBOARD_LIMITS.coordinateMin);
    expect(element.fontSize).toBe(200);
    expect(
      typeof element.content === "string" ? element.content.length : element.content.text.length
    ).toBe(8_000);
  });

  it("resolves a tweak shared by two frames once", () => {
    const { spec } = normalizeWhiteboardSpec({
      tweaks: [{ id: "accent", label: "Accent", kind: "color", value: "#00a3a1" }],
      frames: [
        { id: "a", tweakIds: ["accent"], elements: [] },
        { id: "b", tweakIds: ["accent"], elements: [] }
      ]
    });
    expect(spec.tweaks).toHaveLength(1);
    expect(spec.frames.every((frame) => frame.tweakIds.includes("accent"))).toBe(true);
  });

  it("keeps tweak bindings on elements", () => {
    const { spec } = normalizeWhiteboardSpec({
      tweaks: [{ id: "accent", kind: "color", value: "#00a3a1" }],
      frames: [
        {
          id: "a",
          elements: [
            {
              kind: "text",
              content: "Hi",
              colorTweak: "accent",
              sizeTweak: "size"
            }
          ]
        }
      ]
    });
    const element = spec.frames[0]!.elements[0]!;
    if (element.kind !== "text") throw new Error("expected text");
    expect(element.colorTweak).toBe("accent");
    expect(element.sizeTweak).toBe("size");
  });

  it("keeps a chosen face and uses warm paper when color is omitted", () => {
    const { spec } = normalizeWhiteboardSpec({
      board: { font: "serif", shadow: "none", radius: 4 },
      frames: [
        {
          id: "a",
          font: "mono",
          elements: [
            {
              kind: "text",
              content: "Hi",
              fontSize: 20,
              font: "bogus",
              align: "center",
              lineHeight: 1.4,
              tracking: -0.01
            }
          ]
        }
      ]
    });
    expect(spec.board.color).toBe("#f4f0e8");
    expect(spec.board.font).toBe("serif");
    expect(spec.board.shadow).toBe("none");
    expect(spec.board.radius).toBe(4);
    expect(spec.frames[0]?.font).toBe("mono");
    const text = spec.frames[0]?.elements[0];
    expect(text?.kind).toBe("text");
    if (text?.kind === "text") {
      expect(text.font).toBeUndefined();
      expect(text.align).toBe("center");
      expect(text.lineHeight).toBe(1.4);
      expect(text.tracking).toBe(-0.01);
    }
  });

  it("keeps notes and hidden as valid fields", () => {
    const { spec } = normalizeWhiteboardSpec({
      frames: [{ id: "a", notes: "presenter note", hidden: true, elements: [] }]
    });
    expect(spec.frames[0]!.notes).toBe("presenter note");
    expect(spec.frames[0]!.hidden).toBe(true);
  });
});

describe("mergeWhiteboardSpec", () => {
  const previous: WhiteboardSpec = {
    schemaVersion: 2,
    title: "Board",
    board: { color: "#ffffff" },
    tweaks: [{ id: "accent", label: "Accent", kind: "color", value: "#00a3a1" }],
    frames: [
      {
        id: "f1",
        name: "Poster",
        box: { x: 10, y: 10, width: 600, height: 400 },
        tweakIds: ["accent"],
        elements: [
          { id: "s1", kind: "stroke", points: [{ x: 0, y: 0 }], color: "#101010", width: 2 }
        ],
        notes: "keep me"
      },
      {
        id: "f2",
        name: "Gone",
        box: { x: 0, y: 500, width: 300, height: 200 },
        tweakIds: [],
        elements: []
      }
    ]
  };

  it("keeps notes, box, elements, and tweaks when the frame omits them", () => {
    const { spec } = mergeWhiteboardSpec(previous, {
      frames: [{ id: "f1", name: "Poster (edit)" }]
    });
    const frame = spec.frames.find((entry) => entry.id === "f1");
    expect(frame?.name).toBe("Poster (edit)");
    expect(frame?.notes).toBe("keep me");
    expect(frame?.box).toEqual({ x: 10, y: 10, width: 600, height: 400 });
    expect(frame?.elements.some((element) => element.kind === "stroke")).toBe(true);
    expect(frame?.tweakIds).toEqual(["accent"]);
  });

  it("never deletes by omission — only an explicit remove drops a frame", () => {
    const kept = mergeWhiteboardSpec(previous, { frames: [{ id: "f1", elements: [] }] });
    expect(kept.spec.frames.map((frame) => frame.id)).toEqual(["f1", "f2"]);
    expect(kept.spec.frames[0]!.elements.map((element) => element.id)).toEqual(["s1"]);

    const removed = mergeWhiteboardSpec(previous, { frames: [{ id: "f2", remove: true }] });
    expect(removed.spec.frames.map((frame) => frame.id)).toEqual(["f1"]);
    expect(removed.changes.framesRemoved).toBe(1);
  });

  it('clears the note on notes: ""', () => {
    const { spec } = mergeWhiteboardSpec(previous, {
      frames: [{ id: "f1", notes: "" }]
    });
    expect(spec.frames.find((frame) => frame.id === "f1")?.notes).toBe("");
  });

  it("keeps a chosen face when a later edit only changes the board color", () => {
    const { spec } = mergeWhiteboardSpec(
      { ...previous, board: { color: "#ffffff", font: "serif", shadow: "soft" } },
      { board: { color: "#111111" }, frames: [{ id: "f1" }] }
    );
    expect(spec.board.color).toBe("#111111");
    expect(spec.board.font).toBe("serif");
    expect(spec.board.shadow).toBe("soft");
  });

  it("keeps the board and tweaks when the incoming spec omits them", () => {
    const { spec } = mergeWhiteboardSpec(previous, {
      board: { color: "#f5f5f5" },
      frames: [{ id: "f1" }]
    });
    expect(spec.board.color).toBe("#f5f5f5");
    expect(spec.tweaks).toHaveLength(1);
  });
});

describe("whiteboardSpecRelPath", () => {
  it("sits in the artifact's .mokun directory", () => {
    expect(whiteboardSpecRelPath("artifacts/festival/index.html")).toBe(
      "artifacts/festival/.mokun/specs/index.html.whiteboard.json"
    );
  });
});

describe("connector and shape fields", () => {
  it("reads connector route, ends, sides, weight, and dash — defaults stay omitted", () => {
    const { spec } = normalizeWhiteboardSpec({
      frames: [
        {
          id: "f",
          elements: [
            { id: "a", text: "A" },
            { id: "b", text: "B" }
          ]
        }
      ],
      connectors: [
        {
          from: "a",
          to: "b",
          shape: "orthogonal",
          style: "double",
          fromSide: "bottom",
          toSide: "sideways",
          width: 3.3,
          dash: true
        },
        { from: "b", to: "a", shape: "curve", width: 2 }
      ]
    });
    expect(spec.connectors![0]).toMatchObject({
      shape: "elbow",
      style: "both",
      fromSide: "bottom",
      width: 3.5,
      dash: true
    });
    expect(spec.connectors![0]!.toSide).toBeUndefined();
    expect(spec.connectors![1]).toEqual({
      id: spec.connectors![1]!.id,
      from: "b",
      to: "a",
      color: "#5f6b7a",
      style: "arrow"
    });
  });

  it("puts shorthand text inside a shape; a line holds none", () => {
    const { spec } = normalizeWhiteboardSpec({
      frames: [
        {
          id: "f",
          elements: [
            { id: "d", shape: "rhombus", text: "Ship?", size: 20 },
            { id: "l", shape: "line", text: "x" }
          ]
        }
      ]
    });
    expect(spec.frames[0]!.elements[0]).toMatchObject({
      kind: "shape",
      shape: "diamond",
      content: "Ship?",
      fontSize: 20,
      fill: "#ffffff"
    });
    expect(spec.frames[0]!.elements[1]).not.toHaveProperty("content");
  });

  it("reads the outline's `mind` (type or flag) as a mind-map node, never as a plain shape or text", () => {
    // Live eval wb-mindmap-extend (C-t1, C-t3): the outline lists `el_x mind roundRect`, the model sent `type: "mind"` back.
    const { spec } = normalizeWhiteboardSpec({
      elements: [
        { id: "a", type: "mind", shape: "roundRect", text: "Risiken" },
        { id: "b", kind: "mind", text: "Kosten" },
        { id: "c", text: "Team", mind: true },
        { id: "d", sticky: "Note", mind: true }
      ]
    });
    const [a, b, c, d] = spec.elements!;
    expect(a).toMatchObject({ kind: "shape", shape: "roundRect", mind: true, content: "Risiken" });
    expect(b).toMatchObject({ kind: "shape", shape: "roundRect", mind: true, content: "Kosten" });
    expect(c).toMatchObject({ kind: "shape", shape: "roundRect", mind: true, content: "Team" });
    // A named kind wins over the flag: only a shape is a mind node.
    expect(d).toMatchObject({ kind: "sticky" });
  });
});

describe("free board items and standalone lines", () => {
  const raw = {
    title: "Free",
    frames: [
      {
        id: "f",
        name: "Ideas",
        x: 0,
        y: 0,
        w: 400,
        h: 300,
        elements: [{ id: "a", sticky: "In a frame" }]
      }
    ],
    elements: [
      { id: "free", shape: "diamond", text: "Ship?", x: 600, y: 80, w: 160, h: 120 },
      { id: "note", sticky: "Loose note", x: 600, y: 300 }
    ],
    connectors: [
      { id: "l1", from: "a", to: "free" },
      { id: "l2", from: { x: 900, y: 100 }, to: "note" },
      { id: "l3", fromPoint: { x: 0, y: 700 }, toPoint: { x: 300, y: 700 }, fromSide: "top" },
      { id: "bad", from: "ghost", to: "note" }
    ]
  };

  it("keeps free items in board coordinates and connectors with free ends", () => {
    const { spec, rejected } = normalizeWhiteboardSpec(raw);
    expect(spec.elements?.map((element) => element.id)).toEqual(["free", "note"]);
    expect(spec.elements?.[0]).toMatchObject({
      kind: "shape",
      shape: "diamond",
      box: { x: 600, y: 80 }
    });
    expect(spec.connectors?.map((item) => item.id)).toEqual(["l1", "l2", "l3"]);
    expect(spec.connectors?.[1]).toMatchObject({ fromPoint: { x: 900, y: 100 }, to: "note" });
    expect(spec.connectors?.[2]).not.toHaveProperty("fromSide");
    // Not on the board: reported to the model as an error, not a silent drop.
    expect(rejected.some((line) => line.startsWith("connector 4"))).toBe(true);
  });

  it("renders free items above frames and routes free ends", async () => {
    const { renderWhiteboardHtml } = await import("./whiteboard-render.js");
    const { outlineWhiteboard } = await import("./whiteboard-lint.js");
    const { spec } = normalizeWhiteboardSpec(raw);
    const html = renderWhiteboardHtml(spec).html;
    expect(html.indexOf('data-mokun-id="free"')).toBeGreaterThan(
      html.indexOf('data-mokun-frame="f"')
    );
    expect(html).toContain('data-mokun-connector="l3"');
    const outline = outlineWhiteboard(spec);
    expect(outline).toContain("board items (no frame, board coordinates)");
    expect(outline).toContain("connector l3 (0,700) → (300,700)");
  });

  it('model ops add free items with frame "board" and merge them by id', async () => {
    const { applyWhiteboardOps } = await import("./whiteboard-ops.js");
    const { spec } = normalizeWhiteboardSpec(raw);
    const result = applyWhiteboardOps(spec, [
      { op: "add", frame: "board", id: "n2", sticky: "New free note", x: 900, y: 400 },
      { op: "update", id: "free", text: "Ship now?" },
      { op: "connect", from: "n2", to: { x: 1200, y: 400 } }
    ]);
    expect(result.errors).toEqual([]);
    expect(result.spec.frames).toHaveLength(1);
    expect(result.spec.elements?.find((element) => element.id === "n2")).toMatchObject({
      box: { x: 900, y: 400 }
    });
    expect(result.spec.elements?.find((element) => element.id === "free")).toMatchObject({
      content: "Ship now?"
    });
    expect(result.spec.connectors?.at(-1)).toMatchObject({
      from: "n2",
      toPoint: { x: 1200, y: 400 }
    });
    const merged = mergeWhiteboardSpec(result.spec, { elements: [{ id: "note", remove: true }] });
    expect(merged.spec.elements?.some((element) => element.id === "note")).toBe(false);
    expect(merged.spec.connectors?.some((item) => item.id === "l2")).toBe(false);
  });
});

describe("object attributes and structured kinds", () => {
  it("keeps rotation, group, and lock; strokes never turn", () => {
    const { spec } = normalizeWhiteboardSpec({
      elements: [
        { id: "a", sticky: "A", rotation: -45, group: " g1 ", locked: true },
        { id: "b", sticky: "B", rotation: 720 },
        {
          id: "p",
          points: [
            { x: 0, y: 0 },
            { x: 5, y: 5 }
          ],
          rotation: 30,
          highlight: true
        }
      ]
    });
    expect(spec.elements![0]).toMatchObject({ rotation: 315, group: "g1", locked: true });
    expect(spec.elements![1]).not.toHaveProperty("rotation");
    expect(spec.elements![2]).toMatchObject({ kind: "stroke", highlight: true });
    expect(spec.elements![2]).not.toHaveProperty("rotation");
  });

  it("reads tables, cards, and emoji from shorthand with caps and safe values", () => {
    const { spec, rejected } = normalizeWhiteboardSpec({
      elements: [
        { id: "t", table: [["A", "B", "C"], ["1"]] },
        { id: "k", card: "Launch", assignee: "Ana", due: "soon", color: "#43a047" },
        { id: "e", emoji: "🎉" },
        { id: "bad", emoji: "<b>" }
      ]
    });
    expect(spec.elements![0]).toMatchObject({
      kind: "table",
      rows: [
        ["A", "B", "C"],
        ["1", "", ""]
      ]
    });
    expect(spec.elements![1]).toMatchObject({
      kind: "card",
      title: "Launch",
      assignee: "Ana",
      color: "#43a047"
    });
    expect(spec.elements![1]).not.toHaveProperty("due");
    expect(spec.elements![2]).toMatchObject({ kind: "emoji", emoji: "🎉" });
    expect(spec.elements).toHaveLength(3);
    // A lost item is a model error (with where it was), not a silently dropped field.
    expect(rejected).toEqual([expect.stringMatching(/^board element 4: emoji needs a pictograph/)]);
  });

  it("keeps connector bends and reactions on existing items only", () => {
    const { spec } = normalizeWhiteboardSpec({
      elements: [
        { id: "a", sticky: "A" },
        { id: "b", sticky: "B" }
      ],
      connectors: [
        {
          from: "a",
          to: "b",
          waypoints: [{ x: 10, y: 20 }, { x: "x" }],
          labels: [{ text: "go", at: 2 }, ""]
        }
      ],
      reactions: { a: { "👍": 2, "<x>": 1 }, ghost: { "👍": 1 } }
    });
    expect(spec.connectors![0]).toMatchObject({
      waypoints: [{ x: 10, y: 20 }],
      labels: [{ text: "go", at: 1 }]
    });
    expect(spec.reactions).toEqual({ a: { "👍": 2 } });
  });
});

describe("connectors on board create", () => {
  it("resolves ends named by frame name or exact text, like the edit path", () => {
    const { spec, rejected } = normalizeWhiteboardSpec({
      frames: [
        { id: "f1", name: "Ideas", elements: [{ id: "s", sticky: "Offline mode" }] },
        { id: "f2", name: "Risks", elements: [] }
      ],
      connectors: [
        { from: "Ideas", to: "Risks" },
        { from: "Offline mode", to: "f2" }
      ]
    });
    expect(rejected).toEqual([]);
    expect(spec.connectors?.map((item) => `${item.from}→${item.to}`)).toEqual(["f1→f2", "s→f2"]);
  });

  it("reports a connector it cannot attach as rejected (a model error), naming the ends", () => {
    const { spec, rejected } = normalizeWhiteboardSpec({
      frames: [{ id: "f1", name: "Ideas", elements: [] }],
      connectors: [{ from: "Ideas", to: "Nowhere" }]
    });
    expect(spec.connectors).toBeUndefined();
    expect(rejected.join(" ")).toContain("Nowhere");
  });

  it("reads every connector and comment of a saved board", () => {
    const connectors = Array.from({ length: WHITEBOARD_LIMITS.connectors + 1 }, (_, index) => ({
      fromPoint: { x: index, y: 0 },
      toPoint: { x: index, y: 9 }
    }));
    const comments = Array.from({ length: 201 }, (_, index) => ({
      id: `m${index}`,
      anchor: { x: 1, y: 1 },
      text: "a remark"
    }));
    const { spec, rejected } = normalizeWhiteboardSpec({ connectors, comments });
    expect(spec.connectors).toHaveLength(WHITEBOARD_LIMITS.connectors + 1);
    expect(spec.comments).toHaveLength(201);
    expect(rejected).toEqual([]);
  });
});

describe("tolerant input", () => {
  it("reads JSON-stringified nested arrays and objects", () => {
    const { spec, rejected } = normalizeWhiteboardSpec({
      frames: JSON.stringify([
        {
          id: "f",
          name: "F",
          box: '{"x":10,"y":20,"width":300,"height":200}',
          elements: '[{"id":"a","text":"A"}]'
        }
      ]),
      elements: '[{"id":"b","sticky":"B"}]',
      connectors:
        '[{"from":"a","to":"{\\"x\\":5,\\"y\\":6}","waypoints":"[{\\"x\\":1,\\"y\\":1}]","labels":"[\\"go\\"]"}]',
      tweaks: '[{"id":"t","kind":"color","value":"#112233"}]'
    });
    expect(rejected).toEqual([]);
    expect(spec.frames[0]!.box).toEqual({ x: 10, y: 20, width: 300, height: 200 });
    expect(spec.frames[0]!.elements.map((element) => element.id)).toEqual(["a"]);
    expect(spec.elements?.map((element) => element.id)).toEqual(["b"]);
    expect(spec.connectors?.[0]).toMatchObject({
      from: "a",
      toPoint: { x: 5, y: 6 },
      waypoints: [{ x: 1, y: 1 }],
      labels: [{ text: "go", at: 0.5 }]
    });
    expect(spec.tweaks.map((tweak) => tweak.id)).toEqual(["t"]);
  });

  it("keeps text that merely looks like JSON", () => {
    const { spec } = normalizeWhiteboardSpec({ elements: [{ id: "x", text: "[draft] {idea}" }] });
    const x = spec.elements![0]!;
    expect(x.kind === "text" && x.content).toBe("[draft] {idea}");
  });
});

describe("element geometry limits", () => {
  it("thins a long stroke instead of cutting its tail", () => {
    const points = Array.from({ length: WHITEBOARD_LIMITS.strokePoints * 3 }, (_, index) => ({
      x: index,
      y: index
    }));
    const { spec } = normalizeWhiteboardSpec({ elements: [{ id: "s", kind: "stroke", points }] });
    const stroke = spec.elements![0]!;
    expect(stroke.kind).toBe("stroke");
    if (stroke.kind !== "stroke") return;
    expect(stroke.points).toHaveLength(WHITEBOARD_LIMITS.strokePoints);
    expect(stroke.points.at(-1)).toEqual(points.at(-1));
  });

  it("clamps sizes to a positive minimum", () => {
    const { spec } = normalizeWhiteboardSpec({
      elements: [{ id: "r", shape: "rect", x: 0, y: 0, w: -300, h: 0 }]
    });
    const r = spec.elements![0]!;
    expect(r.kind !== "stroke" && r.box.width).toBeGreaterThan(0);
    expect(r.kind !== "stroke" && r.box.height).toBeGreaterThan(0);
  });
});

/** Eval wb-create-retro (2026-10-05): notes sent as `{text, color}` became green letters without a word. */
describe("reading notes on what an element became", () => {
  const noKind = /no kind named, so this is plain text/;

  it("says a word-guessed text with a palette or paper-light color is plain text, once per frame", () => {
    const { spec, dropped } = normalizeWhiteboardSpec({
      board: { color: "#f8f9fa" },
      frames: [
        {
          name: "Aktionen",
          elements: [
            { id: "Aktion 1", text: "Pipeline planen", color: "green" },
            { id: "Aktion 2", text: "Docs aktualisieren", color: "#e0e7ff" }
          ]
        }
      ]
    });
    const [first, second] = spec.frames[0]!.elements;
    // Read as the contract says (no kind is flipped by a guess): plain text in green ink.
    expect(first?.kind === "text" && first.color).toBe("#2e9d57");
    expect(second?.kind).toBe("text");
    expect(dropped).toEqual([
      // The forms the words could have meant: a note (and its conversion), or ONE mind-map element and the op that grows it.
      expect.stringMatching(
        /^element 1 on frame "Aktionen": no kind named, so this is plain text .* \{op:"update", id, kind:"sticky"\}\. A mind map: ONE element \{mindmap:"Topic", children:\[.*\{op:"add", parent:"<node>", text\}$/
      ),
      expect.stringMatching(/^element 2 on frame "Aktionen": no kind named/)
    ]);
  });

  it("stays quiet for plain text, a named text kind, and dark or contrasting ink", () => {
    const { dropped } = normalizeWhiteboardSpec({
      frames: [
        {
          name: "F",
          elements: [
            { text: "Heading", size: 28 },
            { kind: "text", text: "Explicit", color: "green" },
            { type: "text", text: "Typed", color: "pink" },
            { text: "Dark ink", color: "#1a1a2e" },
            { text: "Blue ink", color: "#2563eb" },
            { text: "Black", color: "black" },
            { sticky: "A note", color: "green" }
          ]
        }
      ]
    });
    expect(dropped.filter((note) => noKind.test(note))).toEqual([]);
  });

  it("measures light ink against the board it sits on", () => {
    const light = { frames: [{ name: "F", elements: [{ text: "White", color: "#ffffff" }] }] };
    expect(normalizeWhiteboardSpec(light).dropped.some((note) => noKind.test(note))).toBe(true);
    const onDark = normalizeWhiteboardSpec({ ...light, board: { color: "#1e293b" } }).dropped;
    expect(onDark.some((note) => noKind.test(note))).toBe(false);
  });

  it("reports a color it cannot read instead of silently painting the default", () => {
    const { spec, dropped } = normalizeWhiteboardSpec({
      board: { color: "beige" },
      frames: [
        {
          name: "F",
          elements: [
            { sticky: "Idee", color: "grün" },
            { shape: "rect", color: "light green" },
            { sticky: "ok", color: "#c8e6c9" }
          ]
        }
      ]
    });
    const [note] = spec.frames[0]!.elements;
    expect(note?.kind === "sticky" && note.color).toBe("#fef3bd");
    expect(dropped).toEqual([
      expect.stringMatching(
        /^board: color "beige" is not a board color, so the default was used — send yellow\|.* or #rrggbb$/
      ),
      expect.stringMatching(/^element 1 on frame "F": color "grün" is not a board color/),
      expect.stringMatching(/^element 2 on frame "F": color "light green" is not a board color/)
    ]);
  });

  it("never reads a prototype key as a palette color", () => {
    const { spec, dropped } = normalizeWhiteboardSpec({
      frames: [{ name: "F", elements: [{ sticky: "x", color: "constructor" }] }]
    });
    const [note] = spec.frames[0]!.elements;
    expect(note?.kind === "sticky" && note.color).toBe("#fef3bd");
    expect(dropped[0]).toContain('color "constructor" is not a board color');
  });
});
