import { readdir } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { formatToolResult } from "../agent/presentation/formatters/tool-results.js";
import { mergeWhiteboardSpec } from "./whiteboard-edit-merge.js";
import { coerceWhiteboardInput } from "./whiteboard-input-coerce.js";
import { whiteboardHints } from "./whiteboard-lint.js";
import { mindChildLinks, mindRoot } from "./whiteboard-mindmap.js";
import { executeBuiltinTool } from "../tools/definitions/handlers/builtin-tool-executor.js";
import { applyWhiteboardOps } from "./whiteboard-ops.js";
import { findOwnedElement, ownedElements } from "./whiteboard-owners.js";
import { contentText } from "./whiteboard-shorthand.js";
import { normalizeWhiteboardSpec, type WhiteboardSpec } from "./whiteboard-spec.js";
import { webFetchPageFromContent } from "../tools/web/web-fetch-result.js";

/**
 * The failure classes of a real local-model session ("AI in Unternehmen"
 * mind map, 40 tool calls): opaque ids the model pattern-completed into ids
 * that did not exist, whole-board re-sends that duplicated every item, and
 * ops whose JSON came apart reported as `no element ""`.
 */

function ids(spec: WhiteboardSpec): string[] {
  return ownedElements(spec).map(({ element }) => element.id);
}

function texts(spec: WhiteboardSpec): string[] {
  return ownedElements(spec).map(({ element }) =>
    "content" in element ? contentText(element.content ?? "") : ""
  );
}

function mindmapBoard(): WhiteboardSpec {
  return normalizeWhiteboardSpec({
    title: "AI in Unternehmen",
    frames: [
      {
        name: "AI in Unternehmen",
        elements: [
          { shape: "rect", text: "AI in Unternehmen", x: 480, y: 250, w: 280, h: 80 },
          { shape: "sticky", text: "Chatbots / Assistenten", x: 340, y: 75, w: 190, h: 50 },
          { shape: "sticky", text: "Qualität & Produktion", x: 340, y: 255, w: 190, h: 50 }
        ]
      }
    ]
  }).spec;
}

describe("readable element ids", () => {
  it("derives ids from the words, ascii-folded, and renumbers repeats", () => {
    const spec = mindmapBoard();
    expect(ids(spec)).toEqual([
      "el_ai_in_unternehmen",
      "el_chatbots_assistenten",
      "el_qualitat_produktion"
    ]);
    const twice = normalizeWhiteboardSpec({
      frames: [
        { name: "Ideas", elements: [{ sticky: "Idea" }, { sticky: "Idea" }, { sticky: "" }] }
      ]
    });
    expect(ids(twice.spec)).toEqual(["el_idea", "el_idea_2", "el_sticky"]);
    // Renumbering an id the input never chose is not news for the model.
    expect(twice.dropped.join(" ")).not.toContain("already used");
  });

  it("keeps ids the input chose, and reports a repeated one", () => {
    const spec = normalizeWhiteboardSpec({
      frames: [
        {
          name: "A",
          elements: [
            { id: "x1", sticky: "a" },
            { id: "x1", sticky: "b" }
          ]
        }
      ]
    });
    expect(ids(spec.spec)).toEqual(["x1", "x1_2"]);
    expect(spec.dropped.join(" ")).toContain('"x1" is already used');
  });

  it("gives an added item a free readable id, and refuses a chosen id that exists", () => {
    const edit = applyWhiteboardOps(mindmapBoard(), [
      { op: "add", frame: "AI in Unternehmen", sticky: "Chatbots / Assistenten" },
      { op: "add", frame: "AI in Unternehmen", sticky: "Other", id: "el_chatbots_assistenten" }
    ]);
    expect(ids(edit.spec)).toContain("el_chatbots_assistenten_2");
    expect(edit.errors).toEqual([
      'element id "el_chatbots_assistenten" already exists — use update'
    ]);
  });

  it('reads {shape: "sticky"} as a note, not a rect', () => {
    const element = mindmapBoard().frames[0]!.elements[1]!;
    expect(element.kind).toBe("sticky");
  });
});

describe("ops name elements the way a model does", () => {
  it("moves by id, by exact words, and by the readable id rebuilt from the words", () => {
    const edit = applyWhiteboardOps(mindmapBoard(), [
      { op: "move", id: "el_chatbots_assistenten", x: 800, y: 20 },
      { op: "move", text: "Qualität & Produktion", x: 800, y: 90 },
      { op: "update", id: "ai in unternehmen", fill: "#2563eb" }
    ]);
    expect(edit.errors).toEqual([]);
    const at = (id: string) => {
      const found = findOwnedElement(edit.spec, id)!.element;
      return found.kind === "stroke" ? undefined : { x: found.box.x, y: found.box.y };
    };
    expect(at("el_chatbots_assistenten")).toEqual({ x: 800, y: 20 });
    expect(at("el_qualitat_produktion")).toEqual({ x: 800, y: 90 });
    expect(texts(edit.spec)).toContain("Qualität & Produktion");
    // A board made before readable ids: the id rebuilt from the words still finds the item.
    const legacy = normalizeWhiteboardSpec({
      frames: [
        { name: "F", elements: [{ id: "el_muo1ciyd_10", sticky: "Chatbots / Assistenten" }] }
      ]
    }).spec;
    expect(
      applyWhiteboardOps(legacy, [{ op: "remove", id: "el_chatbots_assistenten" }]).changes
        .elementsRemoved
    ).toBe(1);
  });

  it("says which ids an ambiguous name means, and what a target-less op lacks", () => {
    const spec = normalizeWhiteboardSpec({
      frames: [{ name: "F", elements: [{ sticky: "Idea" }, { sticky: "Idea" }] }]
    }).spec;
    const edit = applyWhiteboardOps(spec, [
      { op: "remove", text: "Idea" },
      { op: "update", x: 10 }
    ]);
    expect(edit.errors[0]).toContain('"Idea" matches 2 items (el_idea, el_idea_2)');
    expect(edit.errors[1]).toContain("names no element");
    expect(edit.changes.elementsRemoved).toBe(0);
  });

  it('rejects an op whose JSON came apart, naming the garbled key instead of `no element ""`', () => {
    // Verbatim argument shape from the session: Python quotes inside JSON keys.
    const edit = applyWhiteboardOps(mindmapBoard(), [
      { op: "move", frame: "frame_1", "id': 'el_chatbots_assistenten', ": ": 250, " }
    ]);
    expect(edit.errors).toHaveLength(1);
    expect(edit.errors[0]).toContain("JSON came apart");
    expect(edit.errors[0]).toContain(`"id': '…', "`);
    expect(edit.errors[0]).not.toContain('no element ""');
    expect(edit.changes.elementsUpdated).toBe(0);
  });

  it("keeps a topic key with spaces valid", () => {
    const edit = applyWhiteboardOps(normalizeWhiteboardSpec({ title: "B" }).spec, [
      { op: "add_mindmap", "Risks & Q3": ["Budget"] }
    ]);
    expect(edit.errors).toEqual([]);
    expect(texts(edit.spec)).toEqual(expect.arrayContaining(["Risks & Q3", "Budget"]));
  });
});

describe("re-sending the whole board", () => {
  it("updates items with the same words instead of duplicating them", () => {
    const before = mindmapBoard();
    const edit = mergeWhiteboardSpec(before, {
      frames: [
        {
          name: "AI in Unternehmen",
          elements: [
            { shape: "rect", text: "AI in Unternehmen", x: 480, y: 250, w: 280, h: 80 },
            // Same words, another kind and a stale invented id: still that note.
            {
              id: "el_muo1ciyd_A",
              shape: "sticky",
              text: "Chatbots / Assistenten",
              x: 380,
              y: 75,
              w: 190,
              h: 50
            },
            { sticky: "qualität  & produktion", x: 380, y: 135 },
            { sticky: "Neu", x: 380, y: 400 }
          ]
        }
      ]
    });
    expect(edit.errors).toEqual([]);
    expect(ids(edit.spec)).toEqual([...ids(before), "el_neu"]);
    expect(edit.changes).toMatchObject({ elementsAdded: 1, elementsUpdated: 2 });
  });

  it("changes a matched item's kind only when the re-send names one", () => {
    const start = normalizeWhiteboardSpec({
      frames: [
        {
          name: "F",
          elements: [
            { text: "Pipeline planen", color: "green" },
            { sticky: "Fast CI", color: "blue" }
          ]
        }
      ]
    }).spec;
    const edit = mergeWhiteboardSpec(start, {
      frames: [
        {
          name: "F",
          elements: [
            { sticky: "Pipeline planen", color: "green" },
            { text: "Fast CI", x: 300 }
          ]
        }
      ]
    });
    expect(edit.errors).toEqual([]);
    expect(ids(edit.spec)).toEqual(ids(start));
    const [converted, kept] = edit.spec.frames[0]!.elements;
    expect(converted).toMatchObject({ kind: "sticky", color: "#d3f9d8" });
    // `{text}` is the words key of every kind: it never turns a note into plain text.
    expect(kept).toMatchObject({ kind: "sticky", color: "#d0ebff", box: { x: 300 } });
  });

  it("matches each existing item once, so two new items with the same words are both kept", () => {
    const start = normalizeWhiteboardSpec({
      frames: [{ name: "F", elements: [{ sticky: "Idea" }] }]
    }).spec;
    const edit = mergeWhiteboardSpec(start, {
      frames: [
        { name: "F", elements: [{ sticky: "Idea" }, { sticky: "Idea" }, { sticky: "Idea" }] }
      ]
    });
    expect(ids(edit.spec)).toEqual(["el_idea", "el_idea_2", "el_idea_3"]);
  });
});

describe("frame fit", () => {
  it("grows a frame left and up for items placed at negative coordinates, without moving them on the board", () => {
    const spec = normalizeWhiteboardSpec({
      frames: [{ name: "F", x: 100, y: 100, w: 400, h: 300, elements: [] }]
    }).spec;
    const edit = applyWhiteboardOps(spec, [
      { op: "add", frame: "F", sticky: "Left", x: -10, y: -20, w: 180, h: 55 }
    ]);
    const frame = edit.spec.frames[0]!;
    const note = frame.elements[0]!;
    if (note.kind === "stroke") throw new Error("unexpected stroke");
    expect(frame.box.x + note.box.x).toBe(90);
    expect(frame.box.y + note.box.y).toBe(80);
    expect(note.box.x).toBeGreaterThanOrEqual(0);
    expect(whiteboardHints(edit.spec).join(" ")).not.toContain("stick out");
    // A move by an op fits the frame too.
    const moved = applyWhiteboardOps(edit.spec, [{ op: "move", id: note.id, x: -50, y: 10 }]);
    expect(moved.spec.frames[0]!.box.x).toBeLessThan(frame.box.x);
  });
});

describe("overlap hint", () => {
  it("reports partial overlaps with a move to a free spot, not containment", () => {
    const spec = normalizeWhiteboardSpec({
      frames: [
        {
          name: "F",
          x: 0,
          y: 0,
          w: 1000,
          h: 600,
          elements: [
            { shape: "rect", text: "Center", x: 480, y: 250, w: 280, h: 80 },
            { sticky: "Qualität", x: 380, y: 255, w: 190, h: 50 },
            { shape: "rect", text: "Zone", x: 20, y: 400, w: 300, h: 180 },
            { sticky: "Inside", x: 40, y: 420, w: 100, h: 60 }
          ]
        }
      ]
    }).spec;
    const hints = whiteboardHints(spec).filter((hint) => hint.includes("overlapping"));
    expect(hints).toHaveLength(1);
    expect(hints[0]).toContain("1 overlapping pair");
    expect(hints[0]).toContain("el_center×el_qualitat");
    expect(hints[0]).toContain('{op:"move", id:"el_qualitat", x:776, y:255}');
  });

  it("stays quiet for a laid-out mind map", () => {
    const edit = applyWhiteboardOps(normalizeWhiteboardSpec({ title: "B" }).spec, [
      {
        op: "add",
        mindmap: "AI",
        children: ["Strategie", "Daten", "Menschen", "Risiken", "Technik"]
      }
    ]);
    expect(whiteboardHints(edit.spec).join(" ")).not.toContain("overlapping");
  });
});

describe("mind map re-send", () => {
  const MAP = {
    mindmap: "AI in Unternehmen",
    children: [{ text: "Anwendungen", children: ["Chatbots"] }, "Risiken"]
  };

  it("extends the existing map by words instead of adding a twin", () => {
    const first = applyWhiteboardOps(normalizeWhiteboardSpec({ title: "B" }).spec, [
      { op: "add", ...MAP }
    ]);
    const count = ownedElements(first.spec).length;
    const again = applyWhiteboardOps(first.spec, [
      {
        op: "add",
        mindmap: "AI in Unternehmen",
        children: [{ text: "Anwendungen", children: ["Chatbots", "Prozesse"] }, "Risiken", "Kultur"]
      }
    ]);
    expect(again.errors).toEqual([]);
    expect(ownedElements(again.spec)).toHaveLength(count + 2);
    const roots = ownedElements(again.spec).filter(
      ({ element }) => mindRoot(again.spec, element.id) === element.id
    );
    expect(roots).toHaveLength(1);
    const root = roots[0]!.element.id;
    expect(mindChildLinks(again.spec, root)).toHaveLength(3);
  });

  it("extends one branch named as the topic", () => {
    const first = applyWhiteboardOps(normalizeWhiteboardSpec({ title: "B" }).spec, [
      { op: "add", ...MAP }
    ]);
    const branch = applyWhiteboardOps(first.spec, [
      { op: "add", mindmap: "Risiken", children: ["EU AI Act"] }
    ]);
    const risks = ownedElements(branch.spec).find(
      ({ element }) => "content" in element && contentText(element.content ?? "") === "Risiken"
    )!;
    expect(mindChildLinks(branch.spec, risks.element.id)).toHaveLength(1);
    expect(ownedElements(branch.spec)).toHaveLength(ownedElements(first.spec).length + 1);
  });
});

describe("chat line", () => {
  it("counts items that were not applied", () => {
    const line = formatToolResult({
      toolName: "create_whiteboard_artifact",
      rawOutput: JSON.stringify({
        success: true,
        status: "partial",
        mode: "updated",
        path: "artifacts/b/index.html",
        changes: { framesUpdated: 1 },
        errors: ["17× ops 2, 3, 4, 5, 6 … 18: no element"],
        hints: ["x"],
        quality: { kind: "whiteboard-spec" }
      })
    });
    expect(line).toContain("Board updated · 1 updated · 17 not applied · 1 layout hint");
  });
});

/** Second local session (890b52e8): the model reached for the map at once, then lost turns to these. */
describe("mind map spellings from the second session", () => {
  const CHILDREN = [
    {
      children: ["Chatbots & Customer Service", "Predictive Analytics"],
      text: "Anwendungsbereiche"
    },
    { children: ["KI-Strategie definieren"], text: "Strategie & Führung" },
    "Wettbewerbsvorteile"
  ];

  it('reads the topic from a nested {mindmap: {mindmap: "Topic", children}}', () => {
    const edit = applyWhiteboardOps(normalizeWhiteboardSpec({ title: "B" }).spec, [
      {
        op: "add",
        frame: "KI (AI) in Unternehmen",
        mindmap: { children: CHILDREN, mindmap: "KI (AI) in Unternehmen" }
      }
    ]);
    expect(edit.errors).toEqual([]);
    expect(texts(edit.spec)).toEqual(
      expect.arrayContaining([
        "KI (AI) in Unternehmen",
        "Anwendungsbereiche",
        "Predictive Analytics"
      ])
    );
    expect(ownedElements(edit.spec)).toHaveLength(7);
  });

  it("reads {text, children} as a mind map instead of dropping the children", () => {
    const edit = applyWhiteboardOps(normalizeWhiteboardSpec({ title: "B" }).spec, [
      {
        op: "add",
        frame: "KI (AI) in Unternehmen",
        text: "KI (AI) in Unternehmen",
        children: CHILDREN
      }
    ]);
    expect(edit.errors).toEqual([]);
    expect(ownedElements(edit.spec)).toHaveLength(7);
    expect(
      ownedElements(edit.spec).every(({ element }) => element.kind === "shape" && element.mind)
    ).toBe(true);
  });
});

describe("ops without a path", () => {
  async function call(workspaceRoot: string, args: Record<string, unknown>) {
    return JSON.parse(
      await executeBuiltinTool(
        {
          workspaceRoot,
          webSearch: {
            search: async () => "",
            fetchUrl: async () => webFetchPageFromContent("", "http://fixture.local")
          }
        },
        {
          id: "call_wb",
          type: "function",
          function: { name: "create_whiteboard_artifact", arguments: JSON.stringify(args) }
        }
      )
    ) as { path: string; mode: string };
  }

  it("edit the board saved last instead of creating a second one", async () => {
    const workspaceRoot = await makeTempDir("wb-latest");
    const created = await call(workspaceRoot, {
      title: "KI (AI) in Unternehmen",
      whiteboard: { title: "KI (AI) in Unternehmen", board: {} }
    });
    const edited = await call(workspaceRoot, {
      ops: [{ op: "add", frame: "KI (AI) in Unternehmen", sticky: { color: "yellow", text: "KI" } }]
    });
    expect(edited.mode).toBe("updated");
    expect(edited.path).toBe(created.path);
    const boards = (await readdir(path.join(workspaceRoot, "artifacts"))).filter(
      (name) => !name.startsWith(".")
    );
    expect(boards).toEqual(["ki-ai-in-unternehmen"]);
  });
});

describe("moving an item to another frame", () => {
  const two = () =>
    normalizeWhiteboardSpec({
      frames: [
        { name: "Ideen", elements: [{ sticky: "Export als PDF" }] },
        { name: "Risiken", elements: [{ sticky: "Budget" }] }
      ]
    }).spec;
  const ownerOf = (spec: WhiteboardSpec, id: string) => findOwnedElement(spec, id)?.owner.id;

  it("moves it into the named frame instead of ignoring `frame`", () => {
    const edit = applyWhiteboardOps(two(), [
      { op: "move", id: "el_export_als_pdf", frame: "Risiken" }
    ]);
    expect(edit.errors).toEqual([]);
    expect(ownerOf(edit.spec, "el_export_als_pdf")).toBe("frame_risiken");
    const box = findOwnedElement(edit.spec, "el_export_als_pdf")!.element;
    const budget = findOwnedElement(edit.spec, "el_budget")!.element;
    if (box.kind === "stroke" || budget.kind === "stroke") throw new Error("unexpected stroke");
    expect(box.box.y).toBeGreaterThanOrEqual(budget.box.y + budget.box.height);
    expect(edit.changes.elementsUpdated).toBe(1);
  });

  it("frees it onto the board where it stood, and refuses an unknown frame id", () => {
    const freed = applyWhiteboardOps(two(), [{ op: "update", id: "el_budget", frame: "board" }]);
    expect(ownerOf(freed.spec, "el_budget")).toBe("");
    const stale = applyWhiteboardOps(two(), [
      { op: "move", id: "el_budget", frame: "frame_gibtsnicht", x: 10, y: 10 }
    ]);
    expect(stale.errors[0]).toContain('no frame "frame_gibtsnicht"');
    expect(ownerOf(stale.spec, "el_budget")).toBe("frame_risiken");
  });
});

/** Live eval against the local model (19 tasks): the shapes it sent that were dropped without a word. */
describe("inputs the live eval found dropped", () => {
  it("reads `background` as the board color and lifts spec keys nested under `board`", () => {
    expect(coerceWhiteboardInput({ title: "Q4", background: "#1e293b", frames: [] })).toMatchObject(
      { board: { color: "#1e293b" } }
    );
    const nested = coerceWhiteboardInput({
      board: { title: "Workshop Q4", background: "#1e293b", frames: [{ name: "Ideen" }] }
    }) as Record<string, unknown>;
    expect(nested).toMatchObject({
      title: "Workshop Q4",
      frames: [{ name: "Ideen" }],
      board: { color: "#1e293b" }
    });
    const edit = applyWhiteboardOps(mindmapBoard(), [
      { op: "update_board", background: "#1e293b", title: "Workshop Q4" }
    ]);
    expect(edit.spec.board.color).toBe("#1e293b");
    expect(edit.spec.title).toBe("Workshop Q4");
  });

  it("removes a connector or a frame by the id the outline shows", () => {
    const spec = normalizeWhiteboardSpec({
      frames: [
        { name: "Ideen", elements: [{ sticky: "Offline-Modus" }] },
        { name: "Risiken", elements: [{ sticky: "Budget" }] }
      ],
      connectors: [{ id: "cn_1", from: "Offline-Modus", to: "Budget" }]
    }).spec;
    const edit = applyWhiteboardOps(spec, [
      { op: "remove", id: "cn_1" },
      { op: "remove", id: "Ideen" }
    ]);
    expect(edit.errors).toEqual([]);
    expect(edit.spec.connectors ?? []).toEqual([]);
    expect(edit.spec.frames.map((frame) => frame.name)).toEqual(["Risiken"]);
  });

  it("takes palette names on every color, as paper for fills and ink for lines", () => {
    const spec = normalizeWhiteboardSpec({
      frames: [
        {
          name: "F",
          elements: [
            { shape: "rect", color: "pink", text: "A" },
            { text: "B", color: "red" },
            { sticky: "C", color: "#f0a" }
          ]
        }
      ]
    }).spec;
    const [shape, text, sticky] = spec.frames[0]!.elements;
    expect(shape?.kind === "shape" && shape.fill).toBe("#fcc2d7");
    expect(text?.kind === "text" && text.color).toBe("#e03131");
    expect(sticky?.kind === "sticky" && sticky.color).toBe("#ff00aa");
  });
});

describe("second live eval round", () => {
  it("titles a card sent with only text, and reads assignee/due as a card", () => {
    const edit = applyWhiteboardOps(mindmapBoard(), [
      {
        op: "add",
        frame: "Sprint",
        element: { card: true, text: "Login bauen", assignee: "Anna", due: "2026-10-15" }
      },
      {
        op: "add",
        frame: "Sprint",
        element: { text: "Tests schreiben", assignee: "Ben", due: "2026-10-20" }
      }
    ]);
    const cards = ownedElements(edit.spec)
      .map(({ element }) => element)
      .filter((element) => element.kind === "card");
    expect(
      cards.map((card) => card.kind === "card" && [card.title, card.assignee, card.due])
    ).toEqual([
      ["Login bauen", "Anna", "2026-10-15"],
      ["Tests schreiben", "Ben", "2026-10-20"]
    ]);
    expect(ids(edit.spec)).toContain("el_login_bauen");
  });

  it("adds a node under a mind-map node named as parent", () => {
    const map = applyWhiteboardOps(normalizeWhiteboardSpec({ title: "B" }).spec, [
      {
        op: "add",
        mindmap: "Cloud-Migration",
        children: ["Kosten", { text: "Risiken", children: ["Datenschutz"] }]
      }
    ]).spec;
    const edit = applyWhiteboardOps(map, [
      { op: "add", parent: "Risiken", text: "Vendor Lock-in" }
    ]);
    expect(edit.errors).toEqual([]);
    const risks = findOwnedElement(edit.spec, "el_risiken")!.element.id;
    const children = mindChildLinks(edit.spec, risks).map((link) => link.to);
    expect(children).toContain("el_vendor_lock_in");
    const notMind = applyWhiteboardOps(mindmapBoard(), [
      { op: "add", parent: "Chatbots / Assistenten", text: "X" }
    ]);
    expect(notMind.errors[0]).toContain("is not a mind-map node");
    expect(notMind.errors[0]).toContain(
      'a mind map starts as ONE element {op:"add", frame, mindmap:"Topic", children:[…]}'
    );
  });

  it("reads a `parent` naming a frame as the container, and keeps an item whose parent is no mind node", () => {
    const edit = applyWhiteboardOps(mindmapBoard(), [
      { op: "add", parent: "AI in Unternehmen", sticky: "In the frame" },
      { op: "add", frame: "AI in Unternehmen", parent: "Chatbots / Assistenten", text: "Kept" }
    ]);
    expect(edit.errors).toEqual([]);
    expect(texts(edit.spec)).toEqual(expect.arrayContaining(["In the frame", "Kept"]));
    expect(edit.dropped).toEqual([
      expect.stringMatching(
        /^op 2: parent "Chatbots \/ Assistenten" is not a mind-map node, so this is a plain item — a mind map is ONE element \{mindmap:"Topic"/
      )
    ]);
  });
});

/** Third live round (chat surface): shapes the model sent for a table, an emoji, and ops keys. */
describe("chat-surface eval round", () => {
  it('reads {type: "table", text: [[…]]} as a table and a lone emoji as an emoji sticker', () => {
    const edit = applyWhiteboardOps(mindmapBoard(), [
      {
        op: "add",
        frame: "AI in Unternehmen",
        type: "table",
        text: [
          ["Risiko", "Maßnahme"],
          ["Lock-in", "Exit-Plan"]
        ]
      },
      { op: "add", frame: "AI in Unternehmen", text: "🎉" }
    ]);
    expect(edit.errors).toEqual([]);
    const kinds = ownedElements(edit.spec).map(({ element }) => element.kind);
    expect(kinds).toContain("table");
    expect(kinds).toContain("emoji");
  });

  it('finds the target of an op whose key came back padded ("id ") once the airlock trimmed it', async () => {
    const { normalizeWireArguments } = await import("../agent/airlock/wire-normalizer.js");
    const wire = normalizeWireArguments(
      '{"ops":[{"op":"update","frame":"AI in Unternehmen","id ":"el_chatbots_assistenten","w":400}]}',
      {
        type: "object",
        properties: { ops: { type: "array", items: { type: "object" } } }
      }
    );
    if (!wire) throw new Error("not an object");
    const edit = applyWhiteboardOps(mindmapBoard(), wire.value.ops);
    expect(edit.errors).toEqual([]);
    const note = findOwnedElement(edit.spec, "el_chatbots_assistenten")!.element;
    expect(note.kind !== "stroke" && note.box.width).toBe(400);
  });
});

describe("board lists written inside a frame", () => {
  it("keeps connectors and comments a model nested in a frame", () => {
    // Live eval 2026-10-06 (wb-flowchart): labeled arrows sat in frames[0].connectors.
    const input = {
      title: "Bestellprozess",
      frames: [
        {
          name: "Ablauf",
          elements: [
            { id: "entscheidung", shape: "diamond", text: "Auf Lager?" },
            { id: "versand", shape: "roundRect", text: "Versand" },
            { id: "nachbestellen", shape: "roundRect", text: "Nachbestellen" }
          ],
          connectors: [
            { from: "entscheidung", to: "versand", label: "ja" },
            { from: "entscheidung", to: "nachbestellen", label: "nein" }
          ],
          comments: [{ on: "versand", text: "Mit DHL?" }]
        }
      ],
      connectors: [{ from: "versand", to: "nachbestellen" }]
    };
    const lifted = coerceWhiteboardInput(input) as Record<string, unknown>;
    expect((lifted.frames as Array<Record<string, unknown>>)[0]!.connectors).toBeUndefined();
    const { spec, rejected } = normalizeWhiteboardSpec(input);
    expect(rejected).toEqual([]);
    expect(
      spec.connectors?.map(
        (connector) => connector.labels?.map((label) => label.text).join("") ?? ""
      )
    ).toEqual(["", "ja", "nein"]);
    expect(spec.comments?.length).toBe(1);
  });

  it("reads connector-shaped element entries as connectors", () => {
    // Live eval 2026-10-06 (wb-flowchart, trial 5): arrows as {id, connect: {from, to, label}} elements.
    const { spec, rejected } = normalizeWhiteboardSpec({
      frames: [
        {
          name: "Ablauf",
          elements: [
            { id: "entscheidung", shape: "diamond", text: "Auf Lager?" },
            { id: "versand", shape: "rect", text: "Versand" },
            { id: "nachbestellen", shape: "rect", text: "Nachbestellen" },
            { id: "c1", connect: { from: "entscheidung", to: "versand", label: "ja" } },
            { kind: "arrow", from: "entscheidung", to: "nachbestellen", label: "nein" },
            { from: "versand", to: "nachbestellen" }
          ]
        }
      ]
    });
    expect(rejected).toEqual([]);
    expect(spec.frames[0]!.elements.map((element) => element.id)).toEqual([
      "entscheidung",
      "versand",
      "nachbestellen"
    ]);
    expect(
      spec.connectors?.map(
        (connector) => connector.labels?.map((label) => label.text).join("") ?? ""
      )
    ).toEqual(["ja", "nein", ""]);
  });
});
