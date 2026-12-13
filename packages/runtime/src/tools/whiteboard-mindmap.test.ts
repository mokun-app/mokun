import { describe, expect, it } from "vitest";

import { elementBoardRect, type Rect } from "./whiteboard-geometry.js";
import { layoutMindTree, mindChildLinks, mindNodeSize, mindRoot } from "./whiteboard-mindmap.js";
import { splitMindMapInput } from "./whiteboard-mindmap-input.js";
import { parseMindMapInput } from "./whiteboard-mindmap-read.js";
import { mergeWhiteboardSpec } from "./whiteboard-edit.js";
import { applyWhiteboardOps } from "./whiteboard-ops.js";
import { findOwnedElement, ownedElements } from "./whiteboard-owners.js";
import { contentText } from "./whiteboard-shorthand.js";
import { normalizeWhiteboardSpec, type WhiteboardSpec } from "./whiteboard-spec.js";

function rectOf(spec: WhiteboardSpec, id: string): Rect {
  const found = findOwnedElement(spec, id)!;
  return elementBoardRect(found.owner, found.element);
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

function idByText(spec: WhiteboardSpec, text: string): string {
  const hit = ownedElements(spec).find(
    ({ element }) => "content" in element && contentText(element.content) === text
  );
  if (!hit) throw new Error(`no element "${text}"`);
  return hit.element.id;
}

const COPILOT = {
  mindmap: "Microsoft Copilot",
  children: [
    { text: "Features", children: ["Text", "Data", "Code", "Search"] },
    { text: "Integration", children: ["Word", "Excel", "Teams"] },
    { text: "Pricing", children: ["Pro", "M365"] },
    { text: "Risks", children: ["Privacy", "Hallucinations"] },
    "Outlook"
  ]
};

describe("mind map shorthand", () => {
  it("expands one {mindmap} op into laid-out, linked, branch-colored nodes", () => {
    const base = normalizeWhiteboardSpec({ title: "Copilot" }).spec;
    const { spec, errors } = applyWhiteboardOps(base, [{ op: "add", frame: "board", ...COPILOT }]);
    expect(errors).toEqual([]);
    const nodes = ownedElements(spec).map(({ element }) => element);
    expect(nodes).toHaveLength(17);
    expect(nodes.every((node) => node.kind === "shape" && node.mind)).toBe(true);
    const root = idByText(spec, "Microsoft Copilot");
    expect(mindRoot(spec, idByText(spec, "Hallucinations"))).toBe(root);
    expect(mindChildLinks(spec, root)).toHaveLength(5);

    // Readable: no two nodes overlap, and the root reads light on dark.
    const rects = nodes.map((node) => rectOf(spec, node.id));
    for (const [i, a] of rects.entries())
      for (const b of rects.slice(i + 1)) expect(overlaps(a, b)).toBe(false);
    expect(findOwnedElement(spec, root)!.element).toMatchObject({
      fill: "#2b2622",
      textColor: "#ffffff"
    });

    // Balanced: branches on both sides, links leave the root outward.
    const rootRect = rectOf(spec, root);
    const sides = mindChildLinks(spec, root).map((link) =>
      rectOf(spec, link.to!).x > rootRect.x ? "right" : "left"
    );
    expect(sides).toContain("left");
    expect(sides).toContain("right");
    for (const link of mindChildLinks(spec, root)) {
      expect(link.fromSide).toBe(rectOf(spec, link.to!).x > rootRect.x ? "right" : "left");
    }
    // One color per branch, carried down to its leaves.
    const colors = mindChildLinks(spec, root).map((link) => link.color);
    expect(new Set(colors).size).toBe(5);
    const features = idByText(spec, "Features");
    const featureColor = mindChildLinks(spec, root).find((link) => link.to === features)!.color;
    expect(mindChildLinks(spec, features).every((link) => link.color === featureColor)).toBe(true);
  });

  it("reads the spellings local models send", () => {
    const tree = (raw: Record<string, unknown>) => parseMindMapInput(raw).tree;
    expect(tree({ mindmap: { root: "A", branches: { B: ["b1"], C: [] } } })).toEqual({
      text: "A",
      children: [
        { text: "B", children: [{ text: "b1", children: [] }] },
        { text: "C", children: [] }
      ]
    });
    expect(
      tree({ mind_map: true, text: "A", children: '["x", {"title": "y"}]' })?.children.map(
        (child) => child.text
      )
    ).toEqual(["x", "y"]);
    expect(tree({ mindmap: "A", children: [{ Features: ["f1", "f2"] }] })?.children[0]).toEqual({
      text: "Features",
      children: [
        { text: "f1", children: [] },
        { text: "f2", children: [] }
      ]
    });
    expect(tree({ mindmap: true })).toBeUndefined();
  });

  it("reports a map without a root instead of dropping it silently", () => {
    const base = normalizeWhiteboardSpec({}).spec;
    const { errors } = applyWhiteboardOps(base, [{ op: "add_mindmap", children: ["a"] }]);
    expect(errors[0]).toMatch(/needs a root text/);
  });

  it("puts a map in a frame under its content and grows the frame to hold it", () => {
    const base = normalizeWhiteboardSpec({
      frames: [
        { name: "Map", x: 40, y: 40, w: 400, h: 200, elements: [{ id: "intro", text: "Intro" }] }
      ]
    }).spec;
    const { spec } = applyWhiteboardOps(base, [{ op: "add", frame: "Map", ...COPILOT }]);
    const frame = spec.frames[0]!;
    const intro = rectOf(spec, "intro");
    const root = rectOf(spec, idByText(spec, "Microsoft Copilot"));
    expect(frame.elements).toHaveLength(18);
    for (const element of frame.elements.filter((item) => item.id !== "intro")) {
      const rect = rectOf(spec, element.id);
      expect(rect.y).toBeGreaterThanOrEqual(intro.y + intro.height);
      expect(rect.x + rect.width).toBeLessThanOrEqual(frame.box.x + frame.box.width);
      expect(rect.y + rect.height).toBeLessThanOrEqual(frame.box.y + frame.box.height);
    }
    expect(root.x).toBeGreaterThan(frame.box.x);
  });

  it("splits maps out of a full board into ops, naming an unnamed frame after its topic", () => {
    const { rest, ops } = splitMindMapInput({
      title: "T",
      mindmap: { text: "Top", children: ["a"] },
      elements: [{ text: "note" }, { mindmap: "Free", children: ["b"] }],
      frames: [{ elements: [{ mindmap: "Framed", children: ["c"] }, { sticky: "keep" }] }]
    });
    expect(rest.mindmap).toBeUndefined();
    expect(rest.elements).toEqual([{ text: "note" }]);
    expect(rest.frames).toEqual([{ name: "Framed", elements: [{ sticky: "keep" }] }]);
    expect(ops.map((op) => op.frame)).toEqual(["board", "board", "Framed"]);
  });

  it("hands on stringified arrays parsed even when no map is in them", () => {
    const { rest, ops } = splitMindMapInput({
      elements: JSON.stringify([{ text: "note" }]),
      frames: JSON.stringify([{ name: "F", elements: JSON.stringify([{ sticky: "keep" }]) }])
    });
    expect(ops).toEqual([]);
    expect(rest.elements).toEqual([{ text: "note" }]);
    expect(rest.frames).toEqual([{ name: "F", elements: [{ sticky: "keep" }] }]);
  });
});

/** What `create_whiteboard_artifact` does with a board input: the rest merges (or creates), the pulled-out maps apply after it. */
function sendBoard(input: Record<string, unknown>, existing?: WhiteboardSpec) {
  const split = splitMindMapInput(input);
  const first = existing
    ? mergeWhiteboardSpec(existing, split.rest)
    : { ...normalizeWhiteboardSpec(split.rest), errors: [] as string[] };
  const applied = applyWhiteboardOps(first.spec, split.ops, split.labels);
  const before = "rejected" in first ? first.rejected : first.errors;
  return {
    spec: applied.spec,
    errors: [...before, ...applied.errors],
    dropped: [...first.dropped, ...split.notes, ...applied.dropped]
  };
}

function mindRoots(spec: WhiteboardSpec): string[] {
  return ownedElements(spec)
    .filter(
      ({ element }) =>
        element.kind === "shape" && element.mind && mindRoot(spec, element.id) === element.id
    )
    .map(({ element }) => contentText(element.kind === "shape" ? (element.content ?? "") : ""));
}

function childTexts(spec: WhiteboardSpec, text: string): string[] {
  return mindChildLinks(spec, idByText(spec, text)).map((link) => {
    const child = findOwnedElement(spec, link.to!)!.element;
    return contentText(child.kind === "shape" ? (child.content ?? "") : "");
  });
}

/**
 * Live eval wb-mindmap-create (2026-10-06): a tree arrives in more shapes
 * than `{mindmap, children}`. Structure the model WROTE (parent keys, ids in
 * `children`, a mind marker on a frame) is read as the map; a tree is never
 * guessed from id spelling or words — that case only gets a note saying how.
 */
describe("tree shapes the model writes for a mind map", () => {
  it("builds ONE map from flat items linked by `parent`, keeping their ids", () => {
    const { spec, errors, dropped } = sendBoard({
      title: "KI",
      frames: [
        {
          name: "Mindmap",
          elements: [
            { id: "root", text: "KI im Unternehmen", color: "#2563eb" },
            { id: "vorteile", text: "Vorteile", parent: "root" },
            { id: "vorteile-1", text: "Effizienz", parent: "vorteile" },
            { id: "vorteile-2", text: "Kosten", parentId: "vorteile" },
            { id: "risiken", text: "Risiken", parent: "KI im Unternehmen" },
            { id: "risiken-1", text: "Datenschutz", parent: "risiken" },
            { sticky: "Not in the tree" }
          ]
        }
      ]
    });
    expect(errors).toEqual([]);
    expect(mindRoots(spec)).toEqual(["KI im Unternehmen"]);
    expect(childTexts(spec, "KI im Unternehmen")).toEqual(["Vorteile", "Risiken"]);
    expect(childTexts(spec, "Vorteile")).toEqual(["Effizienz", "Kosten"]);
    expect(idByText(spec, "Effizienz")).toBe("vorteile-1");
    expect(spec.frames[0]!.elements.some((element) => element.kind === "sticky")).toBe(true);
    expect(dropped).toEqual([
      expect.stringMatching(
        /^frame "Mindmap": the 6 items linked by parent\/children are ONE mind map "KI im Unternehmen" — its layout and branch colors replace/
      )
    ]);
  });

  it("reads `children` naming other items' ids as links, and other strings as node words", () => {
    const { spec, errors, dropped } = sendBoard({
      elements: [
        { id: "root", text: "Cloud", children: ["kosten", "team", "Neu"] },
        { id: "kosten", sticky: "Kosten", children: ["Lizenzen"] },
        { id: "team", text: "Team" }
      ]
    });
    expect(errors).toEqual([]);
    expect(mindRoots(spec)).toEqual(["Cloud"]);
    expect(childTexts(spec, "Cloud")).toEqual(["Kosten", "Team", "Neu"]);
    expect(childTexts(spec, "Kosten")).toEqual(["Lizenzen"]);
    // Nothing the model sent gave way: the outline shows the map, no note.
    expect(dropped).toEqual([]);
  });

  it("reads children on any worded kind, mind kinds by type, a root object, and a list after a node", () => {
    const tree = (raw: Record<string, unknown>) => parseMindMapInput(raw).tree;
    const words = (node: ReturnType<typeof tree>) =>
      node?.children.map((child) => [child.text, child.children.map((leaf) => leaf.text)]);
    const board = splitMindMapInput({
      elements: [
        { sticky: "Topic", children: ["x"] },
        { type: "mindmap", root: { text: "KI", nodes: ["a"] } }
      ]
    });
    expect(board.ops.map((op) => parseMindMapInput(op).tree?.text)).toEqual(["Topic", "KI"]);
    expect(
      words(
        tree({
          kind: "Mind Map",
          topic: "KI",
          branches: [{ sticky: "Daten", children: ["DSGVO"] }]
        })
      )
    ).toEqual([["Daten", ["DSGVO"]]]);
    expect(words(tree({ mindmap: "KI", children: ["A", ["a1", "a2"], "B", ["b1"]] }))).toEqual([
      ["A", ["a1", "a2"]],
      ["B", ["b1"]]
    ]);
  });

  it("reports items it could not read as nodes instead of dropping them", () => {
    const { dropped } = applyWhiteboardOps(normalizeWhiteboardSpec({}).spec, [
      { op: "add", mindmap: "KI", children: [["x", "y"], "A", { color: "red" }] }
    ]);
    expect(dropped).toEqual([expect.stringMatching(/^op 1: 3 mind-map item\(s\) had no words/)]);
  });

  it("leaves links that make no tree plain and says how a mind map is sent", () => {
    const { spec, dropped } = sendBoard({
      elements: [
        { id: "a", text: "A", parent: "b" },
        { id: "b", text: "B", parent: "a" }
      ]
    });
    expect(mindRoots(spec)).toEqual([]);
    expect(ownedElements(spec).map(({ element }) => element.kind)).toEqual(["text", "text"]);
    expect(dropped).toEqual([
      expect.stringMatching(
        /^board elements: items "a", "b" link to two parents, in a circle.* \{mindmap:"Topic", children:/
      )
    ]);
  });

  it("adds an item whose parent is a node already on the board under it, and keeps one with a plain parent", () => {
    const map = sendBoard({
      elements: [
        { mindmap: "Cloud", children: ["Kosten", { text: "Risiken", children: ["Datenschutz"] }] },
        { sticky: "Budget" }
      ]
    }).spec;
    const { spec, errors, dropped } = sendBoard(
      {
        elements: [
          { text: "Vendor Lock-in", parent: "Risiken" },
          { text: "Note", parent: "Budget" }
        ]
      },
      map
    );
    expect(errors).toEqual([]);
    expect(mindRoots(spec)).toEqual(["Cloud"]);
    expect(childTexts(spec, "Risiken")).toEqual(["Datenschutz", "Vendor Lock-in"]);
    expect(
      ownedElements(spec).some(
        ({ element }) => element.kind === "text" && contentText(element.content) === "Note"
      )
    ).toBe(true);
    expect(dropped).toEqual([
      expect.stringMatching(
        /item "Note": parent "Budget" is not a mind-map node, so this is a plain item/
      )
    ]);
  });

  it("reads a map named on a frame or the board, and a frame's `children` as its elements", () => {
    const { spec, errors } = sendBoard({
      title: "Board",
      mindmap: "Top",
      children: ["t1"],
      frames: [
        { name: "KI", type: "mindmap", children: ["a", { text: "b", children: ["b1"] }] },
        { name: "Notes", children: [{ sticky: "keep" }] }
      ]
    });
    expect(errors).toEqual([]);
    expect(mindRoots(spec).sort()).toEqual(["KI", "Top"]);
    expect(childTexts(spec, "Top")).toEqual(["t1"]);
    expect(childTexts(spec, "b")).toEqual(["b1"]);
    expect(
      spec.frames.find((frame) => frame.name === "Notes")!.elements.map((element) => element.kind)
    ).toEqual(["sticky"]);
  });

  it("reads plain texts that repeat a branch's words beside the map as those nodes, not a second copy", () => {
    // Live eval wb-mindmap-create (runs-fix2 F-t1): the map, each branch again with its children, and every leaf again as a text.
    const { spec, errors, dropped } = sendBoard({
      frames: [
        {
          name: "Mindmap",
          elements: [
            { text: "KI im Unternehmen", size: 28 },
            { id: "root", mindmap: "KI im Unternehmen", children: ["Effizienz", "Daten"] },
            { text: "Effizienz", color: "#4a90d9", children: ["Automatisierung", "Ressourcen"] },
            { text: "Automatisierung", color: "#7ab3e8" },
            { text: "Ressourcen", color: "#7ab3e8" },
            { text: "Daten", color: "#e8943a", children: ["Predictive Analytics"] },
            { text: "Predictive Analytics", color: "#f0b87a" },
            { sticky: "Daten" }
          ]
        }
      ]
    });
    expect(errors).toEqual([]);
    expect(mindRoots(spec)).toEqual(["KI im Unternehmen"]);
    expect(childTexts(spec, "Effizienz")).toEqual(["Automatisierung", "Ressourcen"]);
    // The heading with the topic's words and the named note stay; the repeated leaves are the nodes.
    expect(
      spec.frames[0]!.elements.filter((element) => element.kind !== "shape").map(
        (element) => element.kind
      )
    ).toEqual(["text", "sticky"]);
    expect(dropped).toEqual([
      expect.stringMatching(
        /^frame "Mindmap": 3 plain text\(s\) repeat the words of mind-map nodes, so they are those nodes/
      )
    ]);
  });

  it("draws a linked tree's connectors as its links, and connects the rest once the map exists", () => {
    const { spec, errors } = sendBoard({
      elements: [
        { id: "root", text: "Root" },
        { id: "a", text: "A", parent: "root" },
        { id: "b", text: "B", parent: "root" },
        { id: "note", sticky: "Side note" }
      ],
      connectors: [
        { from: "root", to: "a" },
        { from: "b", to: "root" },
        { from: "note", to: "a", label: "see" }
      ]
    });
    expect(errors).toEqual([]);
    expect(mindRoots(spec)).toEqual(["Root"]);
    expect(spec.connectors).toHaveLength(3);
    expect(spec.connectors!.find((connector) => connector.from === "note")).toMatchObject({
      to: "a",
      labels: [{ text: "see" }]
    });
  });
});

describe("mind layout", () => {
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

  it("sizes nodes to their text, wrapping past the level's max width", () => {
    expect(mindNodeSize("Hi", 2).width).toBe(96);
    const long = mindNodeSize("A much longer branch label here", 1);
    expect(long.width).toBeGreaterThan(200);
    const wrapped = mindNodeSize("x".repeat(120), 2);
    expect(wrapped.width).toBe(240);
    expect(wrapped.height).toBeGreaterThan(mindNodeSize("x", 2).height);
  });
});
