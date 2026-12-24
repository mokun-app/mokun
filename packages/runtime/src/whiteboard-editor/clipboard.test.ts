import { describe, expect, it } from "vitest";

import { normalizeWhiteboardSpec } from "../whiteboard/whiteboard-spec.js";
import type { WhiteboardSpec } from "../whiteboard/whiteboard-spec-types.js";
import { clipOf, decodeClip, pasteClipAt } from "./clipboard.js";
import { locate } from "./commands.js";
import { alignItems, distributeItems } from "./commands-arrange.js";
import { addMindChild, addMindRoot } from "./commands-blocks.js";

function board(): WhiteboardSpec {
  return normalizeWhiteboardSpec({
    title: "Clip",
    frames: [
      {
        id: "f",
        name: "Frame",
        x: 0,
        y: 0,
        w: 400,
        h: 300,
        elements: [{ id: "in", sticky: "In", x: 20, y: 20, w: 100, h: 100 }]
      }
    ],
    elements: [
      { id: "g1", sticky: "G1", x: 600, y: 0, w: 100, h: 100 },
      { id: "g2", sticky: "G2", x: 800, y: 0, w: 100, h: 100 }
    ]
  }).spec;
}

describe("clipboard", () => {
  it("copies a mind node with its branch and the links inside it", () => {
    const root = addMindRoot(board(), { x: 1000, y: 600 });
    const child = addMindChild(root.spec, root.id);
    const grandchild = addMindChild(child.spec, child.id!);
    const clip = clipOf(grandchild.spec, [child.id!]);
    expect(clip.items.map((item) => item.element.id).sort()).toEqual(
      [child.id, grandchild.id].sort()
    );
    expect(clip.connectors).toHaveLength(1);
  });

  it("pastes with fresh group ids and never locked, like duplicate", () => {
    const spec = board();
    for (const element of spec.elements ?? []) {
      element.group = "group-original";
      element.locked = true;
    }
    const clip = clipOf(spec, ["g1"]);
    expect(clip.items).toHaveLength(2);
    const pasted = pasteClipAt(spec, clip, { x: 2000, y: 2000 })!;
    const copies = pasted.ids.map((id) => locate(pasted.spec, id)!.element);
    expect(copies).toHaveLength(2);
    expect(new Set(copies.map((copy) => copy.group)).size).toBe(1);
    expect(copies[0]!.group).not.toBe("group-original");
    expect(copies.some((copy) => copy.locked)).toBe(false);
  });
});

describe("arrange with a frame and its item both picked", () => {
  it("moves the item once, with its frame", () => {
    const spec = normalizeWhiteboardSpec({
      title: "Align",
      frames: [
        {
          id: "f",
          name: "F",
          x: 200,
          y: 0,
          w: 300,
          h: 200,
          elements: [{ id: "in", sticky: "In", x: 20, y: 20, w: 100, h: 100 }]
        }
      ],
      elements: [
        { id: "free", sticky: "Free", x: 0, y: 400, w: 100, h: 100 },
        { id: "far", sticky: "Far", x: 900, y: 400, w: 100, h: 100 }
      ]
    }).spec;
    const aligned = alignItems(spec, ["f", "in", "free"], "left");
    expect(aligned.frames[0]!.box.x).toBe(0);
    // Still where it sat inside its frame (frame-relative box unchanged).
    expect(locate(aligned, "in")!.element).toMatchObject({ box: { x: 20, y: 20 } });

    const distributed = distributeItems(spec, ["free", "f", "in", "far"], "x");
    expect(locate(distributed, "in")!.element).toMatchObject({ box: { x: 20, y: 20 } });
  });
});

describe("decodeClip", () => {
  const html = (data: unknown) =>
    `<div data-mokun-board-clip="${btoa(unescape(encodeURIComponent(JSON.stringify(data))))}">x</div>`;

  it("round-trips a clip copied from a board", () => {
    const clip = clipOf(board(), ["g1", "g2"]);
    expect(decodeClip(html(clip))).toEqual(clip);
  });

  it("rejects foreign or damaged payloads instead of crashing the paste", () => {
    expect(decodeClip(html({ items: [null] }))).toBeNull();
    expect(
      decodeClip(html({ items: [{ x: 1, y: 2, element: { id: "a", kind: "sticky" } }] }))
    ).toBeNull();
    expect(decodeClip(html({ items: [], connectors: [7] }))).toBeNull();
    expect(decodeClip(html([]))).toBeNull();
    expect(decodeClip(html(null))).toBeNull();
  });
});
