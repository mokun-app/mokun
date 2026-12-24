import { describe, expect, it } from "vitest";

import { whiteboardHints } from "./whiteboard-lint.js";
import { applyWhiteboardOps } from "./whiteboard-ops.js";
import { findOwnedElement } from "./whiteboard-owners.js";
import { normalizeWhiteboardSpec, type WhiteboardSpec } from "./whiteboard-spec.js";

/** The order flowchart of live eval wb-flowchart, with the decision drawn as `decision`. */
function flowchart(
  decision: Record<string, unknown>,
  labels: [string, string] = ["ja", "nein"]
): WhiteboardSpec {
  return normalizeWhiteboardSpec({
    frames: [
      {
        name: "Ablauf",
        elements: [
          { id: "start", shape: "ellipse", text: "Start" },
          { id: "pruefen", shape: "rect", text: "Bestellung prüfen" },
          { id: "lager", text: "Auf Lager?", ...decision },
          { id: "versand", shape: "rect", text: "Versand", x: 24, y: 600 },
          { id: "nachbestellen", shape: "rect", text: "Nachbestellen", x: 300, y: 600 }
        ]
      }
    ],
    connectors: [
      { from: "start", to: "pruefen" },
      { from: "pruefen", to: "lager" },
      { from: "lager", to: "versand", label: labels[0] },
      { from: "lager", to: "nachbestellen", label: labels[1] }
    ]
  }).spec;
}

const decisionHint = (spec: WhiteboardSpec) =>
  whiteboardHints(spec).filter((hint) => hint.includes("flowchart decisions"));

/** Live eval wb-flowchart (runs-wb2, C-t2): "Auf Lager?" drawn as roundRect / rect while its exits carry ja/nein. */
describe("flowchart decision hint", () => {
  it("names a non-diamond node that differently labeled connectors leave, with the update that fixes it", () => {
    const spec = flowchart({ shape: "roundRect" });
    expect(decisionHint(spec)).toEqual([
      'lager "Auf Lager?" is a roundRect that 2 labeled connectors leave ("ja", "nein") — ' +
        'flowchart decisions are usually diamond: {op:"update", id:"lager", shape:"diamond"}'
    ]);
    // Report only: the shape the model chose is kept until it acts on the hint.
    expect(findOwnedElement(spec, "lager")!.element).toMatchObject({
      kind: "shape",
      shape: "roundRect"
    });
    const fixed = applyWhiteboardOps(spec, [{ op: "update", id: "lager", shape: "diamond" }]);
    expect(fixed.errors).toEqual([]);
    expect(findOwnedElement(fixed.spec, "lager")!.element).toMatchObject({
      kind: "shape",
      shape: "diamond"
    });
    expect(decisionHint(fixed.spec)).toEqual([]);
  });

  it("names a decision sent as a note, and its update turns the note into a diamond with its words", () => {
    const spec = flowchart({ sticky: true });
    expect(decisionHint(spec)[0]).toMatch(
      /^lager "Auf Lager\?" is a sticky that 2 labeled connectors leave/
    );
    const fixed = applyWhiteboardOps(spec, [{ op: "update", id: "lager", shape: "diamond" }]);
    expect(findOwnedElement(fixed.spec, "lager")!.element).toMatchObject({
      kind: "shape",
      shape: "diamond",
      content: "Auf Lager?"
    });
  });

  it("stays quiet for a diamond, a plain chain, and exits that share one label", () => {
    expect(decisionHint(flowchart({ shape: "diamond" }))).toEqual([]);
    expect(decisionHint(flowchart({ shape: "rect" }, ["", ""]))).toEqual([]);
    expect(decisionHint(flowchart({ shape: "rect" }, ["weiter", "weiter"]))).toEqual([]);
  });

  it("stays quiet for a mind map", () => {
    const map = applyWhiteboardOps(normalizeWhiteboardSpec({}).spec, [
      { op: "add", mindmap: "KI", children: ["A", "B"] }
    ]).spec;
    const labeled = applyWhiteboardOps(map, [
      { op: "connect", from: "KI", to: "A", label: "x" },
      { op: "connect", from: "KI", to: "B", label: "y" }
    ]).spec;
    expect(decisionHint(labeled)).toEqual([]);
  });
});

describe("boards sized in a unit of their own", () => {
  // Live eval wb-create-retro 2026-10-06 (G-t2): every note at x:5, y:8, width:4.5, height:1.
  const board = (size: { w: number; h: number }) =>
    normalizeWhiteboardSpec({
      frames: [
        {
          name: "Retro Board",
          elements: ["Lief gut", "Teamkommunikation war top", "Verbessern", "Doku nachziehen"].map(
            (text, index) => ({
              shape: "roundRect",
              text,
              x: 5 + index * 6,
              y: 8,
              width: size.w,
              height: size.h
            })
          )
        }
      ]
    }).spec;

  it("says once, first, that x/y/w/h are pixels", () => {
    const hints = whiteboardHints(board({ w: 4.5, h: 1 }));
    expect(hints[0]).toContain('4 of 4 items in "Retro Board" are only a few px');
    expect(hints.filter((hint) => hint.includes("only a few px"))).toHaveLength(1);
  });

  it("stays quiet for a board in pixels", () => {
    expect(
      whiteboardHints(board({ w: 200, h: 120 })).some((hint) => hint.includes("only a few px"))
    ).toBe(false);
  });
});
