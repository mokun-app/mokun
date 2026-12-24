import { describe, expect, it } from "vitest";

import { normalizeWhiteboardSpec } from "../whiteboard/whiteboard-spec.js";
import { boardFlows } from "./design-board-flow.js";

const page = (id: string, name: string, x: number, y: number, extra: object = {}) => ({
  id,
  kind: "page",
  page: `chat-1/artifacts/shop/${name}.html`,
  x,
  y,
  ...extra
});
const ref = (name: string) => `chat-1/artifacts/shop/${name}.html`;

describe("boardFlows", () => {
  it("lists tiles in reading order and the arrows between pages, drawn and derived", () => {
    const { spec } = normalizeWhiteboardSpec({
      elements: [
        page("c", "cart", 400, 0),
        page("p", "pay", 0, 300),
        page("h", "home", 0, 0),
        page("g", "gone", 800, 0, { missing: true }),
        { id: "n", text: "note", x: 0, y: 600 }
      ],
      connectors: [
        { id: "a", from: "h", to: "c", derived: true },
        { id: "b", from: "c", to: "p", style: "both" },
        { id: "l", from: "p", to: "h", style: "line" },
        { id: "m", from: "c", to: "g" },
        { id: "t", from: "h", to: "n" }
      ]
    });
    expect(boardFlows(spec)).toEqual({
      tiles: [ref("home"), ref("cart"), ref("pay")],
      arrows: [
        { from: ref("home"), to: ref("cart") },
        { from: ref("cart"), to: ref("pay") }
      ]
    });
  });

  it("an empty board has no tiles and no arrows", () => {
    expect(boardFlows(normalizeWhiteboardSpec({}).spec)).toEqual({ tiles: [], arrows: [] });
  });
});
