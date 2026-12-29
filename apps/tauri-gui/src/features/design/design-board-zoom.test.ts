import { describe, expect, it } from "vitest";
import {
  BOARD_CLOSED,
  boardInert,
  boardViewReducer,
  historyOwner,
  layerPose,
  type BoardView,
  type BoardViewAction
} from "./design-board-zoom.js";

const TILE = { x: 10, y: 20, width: 300, height: 200 };

function run(...actions: BoardViewAction[]): BoardView {
  return actions.reduce(boardViewReducer, BOARD_CLOSED);
}

describe("boardViewReducer", () => {
  it("zooms in from the open board, settles, and zooms back out to the board", () => {
    expect(run({ type: "open" })).toEqual({ open: true, stage: "out", from: null });
    expect(run({ type: "open" }, { type: "focus", from: TILE })).toEqual({
      open: true,
      stage: "in",
      from: TILE
    });
    const zoomed = run({ type: "open" }, { type: "focus", from: TILE }, { type: "settled" });
    expect(zoomed.stage).toBe("zoomed");
    const leaving = boardViewReducer(zoomed, { type: "leave" });
    expect(leaving).toEqual({ open: true, stage: "leaving", from: TILE });
    expect(boardViewReducer(leaving, { type: "settled" })).toEqual({
      open: true,
      stage: "out",
      from: null
    });
  });

  it("can be left while still growing, and ignores a second double-click on the board underneath", () => {
    const entering = run({ type: "open" }, { type: "focus", from: TILE });
    expect(boardViewReducer(entering, { type: "focus", from: { ...TILE, x: 99 } })).toBe(entering);
    expect(boardViewReducer(entering, { type: "leave" }).stage).toBe("leaving");
  });

  it("does nothing for a focus while the board is closed, and closing ends a zoom", () => {
    expect(run({ type: "focus", from: TILE })).toBe(BOARD_CLOSED);
    expect(run({ type: "open" }, { type: "focus", from: TILE }, { type: "close" })).toBe(
      BOARD_CLOSED
    );
  });

  it("lets the page over an open board fall back when the board is asked for again", () => {
    const zoomed = run({ type: "open" }, { type: "focus", from: TILE }, { type: "settled" });
    expect(boardViewReducer(zoomed, { type: "open" }).stage).toBe("leaving");
  });

  it("has nothing to settle or leave while out", () => {
    const board = run({ type: "open" });
    expect(boardViewReducer(board, { type: "settled" })).toBe(board);
    expect(boardViewReducer(board, { type: "leave" })).toBe(board);
  });
});

describe("who owns input", () => {
  const board = run({ type: "open" });
  const entering = run({ type: "open" }, { type: "focus", from: TILE });
  const zoomed = boardViewReducer(entering, { type: "settled" });
  const leaving = boardViewReducer(zoomed, { type: "leave" });

  it("gives the board the pointer and ⌘Z only while it is out", () => {
    expect(boardInert(board)).toBe(false);
    expect(historyOwner(board)).toBe("board");
    for (const view of [entering, zoomed, leaving]) {
      expect(boardInert(view)).toBe(true);
      expect(historyOwner(view)).toBe("page");
    }
  });

  it("leaves ⌘Z to the page when no board is open", () => {
    expect(historyOwner(BOARD_CLOSED)).toBe("page");
  });
});

describe("layerPose", () => {
  it("keeps the page invisible until its own document has painted, then grows it", () => {
    expect(layerPose("out", true)).toBe("hidden");
    expect(layerPose("in", false)).toBe("waiting");
    expect(layerPose("in", true)).toBe("grow");
    expect(layerPose("zoomed", false)).toBe("shown");
  });

  it("falls back into the tile only a page that was shown, else lets go at once", () => {
    expect(layerPose("leaving", true)).toBe("fall");
    expect(layerPose("leaving", false)).toBe("hidden");
  });
});
