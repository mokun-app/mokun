import { describe, expect, it } from "vitest";

import { buildWhiteboardDocument, readWhiteboardDocument } from "./whiteboard-document.js";
import { mergeWhiteboard3 } from "./whiteboard-merge3.js";
import { normalizeWhiteboardSpec } from "./whiteboard-spec.js";
import type { WhiteboardSpec } from "./whiteboard-spec-types.js";

function base(): WhiteboardSpec {
  return normalizeWhiteboardSpec({
    title: "Board",
    frames: [
      {
        id: "f1",
        name: "Ideas",
        x: 0,
        y: 0,
        w: 600,
        h: 400,
        elements: [
          { id: "a", sticky: "One", x: 20, y: 20 },
          { id: "b", sticky: "Two", x: 240, y: 20 }
        ]
      }
    ]
  }).spec;
}

describe("three-way board merge", () => {
  it("keeps each side's change to different items", () => {
    const mine = structuredClone(base());
    mine.frames[0]!.box.x = 100; // I moved the frame
    const theirs = structuredClone(base());
    theirs.frames[0]!.elements.push({
      id: "c",
      kind: "sticky",
      box: { x: 20, y: 240, width: 200, height: 200 },
      content: "Three",
      color: "#fef3bd",
      fontSize: 18
    });
    const b = theirs.frames[0]!.elements[1]!;
    if (b.kind === "sticky") b.content = "Two (edited)";
    const { spec, conflicts } = mergeWhiteboard3(base(), mine, theirs);
    expect(conflicts).toEqual([]);
    expect(spec.frames[0]!.box.x).toBe(100);
    expect(spec.frames[0]!.elements.map((element) => element.id)).toEqual(["a", "b", "c"]);
    expect(spec.frames[0]!.elements[1]).toMatchObject({ content: "Two (edited)" });
  });

  it("keeps mine on a real conflict and an edit beats a deletion", () => {
    const mine = structuredClone(base());
    const theirs = structuredClone(base());
    const mineA = mine.frames[0]!.elements[0]!;
    const theirsA = theirs.frames[0]!.elements[0]!;
    if (mineA.kind === "sticky") mineA.content = "Mine";
    if (theirsA.kind === "sticky") theirsA.content = "Theirs";
    theirs.frames[0]!.elements = theirs.frames[0]!.elements.filter((element) => element.id !== "b");
    const bMine = mine.frames[0]!.elements[1]!;
    if (bMine.kind === "sticky") bMine.color = "#fcc2d7"; // I edited what they deleted
    const { spec, conflicts } = mergeWhiteboard3(base(), mine, theirs);
    expect(conflicts.sort()).toEqual(["a", "b"]);
    expect(spec.frames[0]!.elements[0]).toMatchObject({ content: "Mine" });
    expect(spec.frames[0]!.elements.some((element) => element.id === "b")).toBe(true);
  });

  it("treats plain and rich text with the same words as unchanged", () => {
    const mine = structuredClone(base());
    const a = mine.frames[0]!.elements[0]!;
    if (a.kind === "sticky") a.content = { text: "One" };
    expect(mergeWhiteboard3(base(), mine, base()).conflicts).toEqual([]);
  });
});

describe("whiteboard file", () => {
  it("round-trips the embedded board and cannot be broken out of by text", () => {
    const spec = normalizeWhiteboardSpec({
      title: "</script><script>alert(1)</script>",
      frames: [{ name: "x", elements: [{ sticky: "</script><!--   ✅" }] }]
    }).spec;
    const html = buildWhiteboardDocument(spec, {
      boardId: "b1",
      bundle: "window.__ok = '</script>';"
    });
    expect(html.match(/<\/script>/g)?.length).toBe(2); // data block + editor block only
    expect(html).not.toContain("<script>alert(1)");
    const back = readWhiteboardDocument(html)!;
    expect(back.boardId).toBe("b1");
    expect(back.spec.frames[0]!.elements[0]).toMatchObject({ content: "</script><!--   ✅" });
  });
});

describe("three-way merge of free board items", () => {
  it("keeps free items both sides added", () => {
    const start = normalizeWhiteboardSpec({ title: "B", frames: [] }).spec;
    const mine = normalizeWhiteboardSpec({
      ...start,
      elements: [{ id: "m", sticky: "mine", x: 10, y: 10 }]
    }).spec;
    const theirs = normalizeWhiteboardSpec({
      ...start,
      elements: [{ id: "t", sticky: "theirs", x: 300, y: 10 }]
    }).spec;
    const { spec } = mergeWhiteboard3(start, mine, theirs);
    expect(spec.elements?.map((element) => element.id).sort()).toEqual(["m", "t"]);
  });
});

describe("three-way merge keeps references whole", () => {
  it("never emits a connector or comment pointing at an item the other side deleted", () => {
    const start = base();
    const mine = structuredClone(start);
    mine.frames[0]!.elements = mine.frames[0]!.elements.filter((element) => element.id !== "b"); // I deleted b
    const theirs = structuredClone(start);
    theirs.connectors = [{ id: "cn", from: "b", to: "a", color: "#5f6b7a", style: "arrow" }];
    theirs.comments = [
      {
        id: "cm",
        anchor: { elementId: "b", fx: 1, fy: 0 },
        text: "why?",
        author: "mokun",
        createdAt: "2026-09-29T00:00:00.000Z"
      }
    ];
    const { spec, conflicts } = mergeWhiteboard3(start, mine, theirs);
    expect(spec.frames[0]!.elements.map((element) => element.id)).toEqual(["a"]);
    expect(spec.connectors ?? []).toEqual([]);
    expect(spec.comments ?? []).toEqual([]);
    expect(conflicts.sort()).toEqual(["cm", "cn"]);
  });

  it("keeps an element moved to another owner once, with the other side's edits", () => {
    const start = base();
    const mine = structuredClone(start);
    const [moved] = mine.frames[0]!.elements.splice(1, 1); // b: frame → board
    mine.elements = [
      { ...moved!, box: { x: 900, y: 900, width: 200, height: 200 } } as typeof moved & object
    ];
    const theirs = structuredClone(start);
    const b = theirs.frames[0]!.elements[1]!;
    if (b.kind === "sticky") b.content = "Two (edited)";
    const { spec, conflicts } = mergeWhiteboard3(start, mine, theirs);
    const all = [...spec.frames.flatMap((frame) => frame.elements), ...(spec.elements ?? [])];
    expect(all.filter((element) => element.id === "b")).toHaveLength(1);
    expect(spec.elements?.[0]).toMatchObject({
      id: "b",
      content: "Two (edited)",
      box: { x: 900, y: 900 }
    });
    expect(conflicts).toEqual([]);
  });

  it("keeps the placement when THEY moved it and I edited it", () => {
    const start = base();
    const theirs = structuredClone(start);
    const [moved] = theirs.frames[0]!.elements.splice(1, 1);
    theirs.elements = [
      { ...moved!, box: { x: 900, y: 900, width: 200, height: 200 } } as typeof moved & object
    ];
    const mine = structuredClone(start);
    const b = mine.frames[0]!.elements[1]!;
    if (b.kind === "sticky") b.content = "Mine";
    const { spec, conflicts } = mergeWhiteboard3(start, mine, theirs);
    const all = [...spec.frames.flatMap((frame) => frame.elements), ...(spec.elements ?? [])];
    expect(all.filter((element) => element.id === "b")).toHaveLength(1);
    expect(spec.elements?.[0]).toMatchObject({ id: "b", content: "Mine", box: { x: 900, y: 900 } });
    expect(conflicts).toEqual([]);
  });
});
