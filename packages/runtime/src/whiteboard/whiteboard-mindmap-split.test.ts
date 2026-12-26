import { describe, expect, it } from "vitest";

import { splitMindMapInput } from "./whiteboard-mindmap-split.js";

describe("splitting mind maps out of a board input", () => {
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
