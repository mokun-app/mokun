import { describe, expect, it } from "vitest";

import { ownedElements } from "../whiteboard/whiteboard-owners.js";
import { normalizeWhiteboardSpec } from "../whiteboard/whiteboard-spec.js";
import { WHITEBOARD_LIMITS, type WhiteboardSpec } from "../whiteboard/whiteboard-spec-types.js";
import { moveItems } from "./commands.js";
import { insertItem, insertStroke } from "./commands-insert.js";
import { connect } from "./commands-connectors.js";

const note = (id: string) => ({
  id,
  kind: "sticky",
  box: { x: 10, y: 10, width: 50, height: 50 },
  content: ""
});

/** A frame and the free board, both at what one model edit may add. */
function fullBoard(): WhiteboardSpec {
  return normalizeWhiteboardSpec({
    frames: [
      {
        id: "f",
        box: { x: 0, y: 0, width: 700, height: 500 },
        elements: Array.from({ length: WHITEBOARD_LIMITS.elementsPerFrame }, (_, i) =>
          note(`in${i}`)
        )
      }
    ],
    elements: Array.from({ length: WHITEBOARD_LIMITS.freeElements }, (_, i) => ({
      ...note(`free${i}`),
      box: { x: 2000, y: 2000, width: 50, height: 50 }
    }))
  }).spec;
}

const count = (spec: WhiteboardSpec) => ownedElements(spec).length;

describe("a user's edits on a full board", () => {
  it("keeps an element dragged into a full frame", () => {
    const spec = fullBoard();
    const moved = moveItems(spec, ["free0"], -1900, -1900);
    expect(count(moved)).toBe(count(spec));
    expect(moved.frames[0]!.elements.map((element) => element.id)).toContain("free0");
  });

  it("keeps a pen stroke and a new note, in a full frame and on a full board", () => {
    const spec = fullBoard();
    const drawn = insertStroke(
      spec,
      [
        { x: 20, y: 20 },
        { x: 60, y: 60 }
      ],
      "#000000"
    );
    expect(count(drawn.spec)).toBe(count(spec) + 1);
    const added = insertItem(drawn.spec, { kind: "sticky", at: { x: 3000, y: 3000 } });
    expect(count(added.spec)).toBe(count(spec) + 2);
  });

  it("keeps a connector past the model's connector budget", () => {
    let spec = fullBoard();
    spec = {
      ...spec,
      connectors: Array.from({ length: WHITEBOARD_LIMITS.connectors }, (_, i) => ({
        id: `c${i}`,
        fromPoint: { x: i, y: 0 },
        toPoint: { x: i, y: 9 },
        color: "#5f6b7a",
        style: "arrow" as const
      }))
    };
    const joined = connect(spec, "free0", "free1");
    expect(joined.spec.connectors).toHaveLength(WHITEBOARD_LIMITS.connectors + 1);
  });

  it("leaves a stroke far from the origin its shape", () => {
    const drawn = insertStroke(
      normalizeWhiteboardSpec({}).spec,
      [
        { x: -3000, y: 100 },
        { x: -2500, y: 13_000 }
      ],
      "#000000"
    );
    expect(drawn.spec.elements![0]).toMatchObject({
      points: [
        { x: -3000, y: 100 },
        { x: -2500, y: 13_000 }
      ]
    });
  });
});
