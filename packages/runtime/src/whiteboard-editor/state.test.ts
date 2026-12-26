import { describe, expect, it } from "vitest";

import { mergeWhiteboard3 } from "../whiteboard/whiteboard-merge3.js";
import { normalizeWhiteboardSpec } from "../whiteboard/whiteboard-spec.js";
import type { WhiteboardSpec } from "../whiteboard/whiteboard-spec-types.js";
import { deleteItems, locate, moveItems } from "./commands.js";
import { insertItem } from "./commands-insert.js";
import { addComment, removeComment, updateComment } from "./commands-board.js";
import { alignItems, ungroupItems } from "./commands-arrange.js";
import { specEqual } from "./spec-equal.js";
import { EditorStore, initialState } from "./state.js";

function board(): WhiteboardSpec {
  return normalizeWhiteboardSpec({
    title: "History",
    elements: [
      { id: "a", sticky: "A", x: 0, y: 0, w: 100, h: 100 },
      { id: "b", sticky: "B", x: 300, y: 0, w: 100, h: 100 }
    ]
  }).spec;
}

function store(spec = board()): EditorStore {
  return new EditorStore(initialState(spec, { revision: "r1" }));
}

function x(spec: WhiteboardSpec, id: string): number | undefined {
  const found = locate(spec, id)?.element;
  return found && found.kind !== "stroke" ? found.box.x : undefined;
}

describe("specEqual", () => {
  it("ignores key order and undefined keys, compares big strings by value", () => {
    const image = `data:image/png;base64,${"A".repeat(200_000)}`;
    expect(specEqual({ a: 1, b: [image, { c: undefined }] }, { b: [`${image}`, {}], a: 1 })).toBe(
      true
    );
    expect(specEqual({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(specEqual([1, 2], [1, 2, 3])).toBe(false);
    expect(specEqual({ a: [] }, { a: {} })).toBe(false);
  });
});

describe("EditorStore history", () => {
  it("ignores commits that change nothing: no undo step, no save", () => {
    const editor = store();
    const spec = editor.state.spec;
    expect(editor.commit(structuredClone(spec))).toBe(false);
    expect(editor.commit(alignItems(spec, ["a"], "left"))).toBe(false);
    expect(editor.commit(ungroupItems(spec, ["a", "b"]))).toBe(false);
    expect(editor.canUndo).toBe(false);
    expect(editor.state.dirty).toBe(false);
    expect(editor.commit(moveItems(spec, ["a"], 10, 0))).toBe(true);
    expect(editor.canUndo).toBe(true);
  });

  it("undo after a host merge replays onto the merged board and keeps Mokun's work", () => {
    const editor = store();
    const base = editor.state.spec;
    editor.commit(moveItems(base, ["a"], 50, 0));
    // Mokun adds a sticky and moves B meanwhile; the save conflict merges it in.
    const theirs = moveItems(
      insertItem(base, { kind: "sticky", at: { x: 600, y: 0 }, text: "Agent" }).spec,
      ["b"],
      0,
      80
    );
    const agentId = (theirs.elements ?? []).find((element) => !["a", "b"].includes(element.id))!.id;
    editor.replaceSpec(mergeWhiteboard3(base, editor.state.spec, theirs).spec, {
      base: theirs,
      baseRevision: "r2"
    });

    editor.undo();
    expect(x(editor.state.spec, "a")).toBe(0);
    expect(locate(editor.state.spec, agentId)).toBeDefined();
    expect(locate(editor.state.spec, "b")?.element).toMatchObject({ box: { y: 80 } });

    editor.redo();
    expect(x(editor.state.spec, "a")).toBe(50);
    expect(locate(editor.state.spec, agentId)).toBeDefined();
  });

  it("abandoning a just-created item joins its creation, and the step vanishes", () => {
    const editor = store();
    const start = editor.state.spec;
    editor.commit(moveItems(start, ["b"], 5, 0));
    const created = insertItem(editor.state.spec, { kind: "text", at: { x: 40, y: 400 } });
    editor.commit(created.spec, { selection: [created.id] });
    const mark = editor.historyMark();
    editor.commit(deleteItems(editor.state.spec, [created.id]), { joinSince: mark, selection: [] });

    expect(locate(editor.state.spec, created.id)).toBeUndefined();
    editor.undo(); // the move, not an invisible empty text
    expect(specEqual(editor.state.spec, start)).toBe(true);
    expect(editor.canUndo).toBe(false);
  });

  it("a fresh comment typed into and then emptied leaves no undo step", () => {
    const editor = store();
    const added = addComment(editor.state.spec, { x: 10, y: 10 });
    editor.commit(added.spec);
    const mark = editor.historyMark();
    editor.commit(updateComment(editor.state.spec, added.id, { text: "hm" }), {
      coalesceKey: `comment:${added.id}`
    });
    editor.commit(updateComment(editor.state.spec, added.id, { text: "" }), {
      coalesceKey: `comment:${added.id}`
    });
    editor.commit(removeComment(editor.state.spec, added.id), { joinSince: mark });
    expect(editor.canUndo).toBe(false);
  });

  it("coalesced edits share one step; one that returns to the start vanishes", () => {
    const editor = store();
    const start = editor.state.spec;
    editor.commit(moveItems(start, ["a"], 10, 0), { coalesceKey: "nudge" });
    editor.commit(moveItems(editor.state.spec, ["a"], 10, 0), { coalesceKey: "nudge" });
    editor.undo();
    expect(specEqual(editor.state.spec, start)).toBe(true);
    expect(editor.canUndo).toBe(false);

    editor.commit(moveItems(start, ["a"], 10, 0), { coalesceKey: "nudge" });
    editor.commit(moveItems(editor.state.spec, ["a"], -10, 0), { coalesceKey: "nudge" });
    expect(editor.canUndo).toBe(false);
  });
});
