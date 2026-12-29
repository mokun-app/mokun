/**
 * The board and the page zoomed into from it, as one small state machine. The
 * board stays mounted underneath for as long as it is open, and so does the
 * page's frame (hidden while `out`, so a zoom never reloads it); a double-click
 * on a tile makes the page grow out of the tile (`in` → `zoomed`) once it has
 * painted, and Escape or the path makes it fall back into it (`leaving` →
 * `out`). While a page is on screen it owns pointer, keys and ⌘Z; the board
 * gets them back only when it is `out`. The Mac runs the same machine
 * (`DesignBoardZoom.swift`).
 */

/** A tile's rect on screen (client coordinates). */
export interface TileRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type ZoomStage = "out" | "in" | "zoomed" | "leaving";

export interface BoardView {
  /** The board is up (over the preview). */
  open: boolean;
  stage: ZoomStage;
  /** The tile the page grows out of and falls back into; present while a page is zoomed into. */
  from: TileRect | null;
}

export type BoardViewAction =
  | { type: "open" }
  | { type: "close" }
  | { type: "focus"; from: TileRect }
  | { type: "settled" }
  | { type: "leave" };

export const BOARD_CLOSED: BoardView = { open: false, stage: "out", from: null };

/** How long the page takes to grow out of its tile and back. @provenance design */
export const BOARD_ZOOM_MS = 280;

/** How long a page that has not painted is waited for before it grows anyway (the paint gate's budget, and a little more). @provenance design */
export const BOARD_REVEAL_WAIT_MS = 5000;

export function boardViewReducer(view: BoardView, action: BoardViewAction): BoardView {
  switch (action.type) {
    case "open":
      // A page over an open board falls back into its tile.
      return view.open
        ? boardViewReducer(view, { type: "leave" })
        : { open: true, stage: "out", from: null };
    case "close":
      return view.open ? BOARD_CLOSED : view;
    case "focus":
      // Only the board takes a double-click: a page already zoomed into owns the pointer.
      return view.open && view.stage === "out"
        ? { open: true, stage: "in", from: action.from }
        : view;
    case "settled":
      if (view.stage === "in") return { ...view, stage: "zoomed" };
      if (view.stage === "leaving") return { open: true, stage: "out", from: null };
      return view;
    case "leave":
      return view.stage === "in" || view.stage === "zoomed" ? { ...view, stage: "leaving" } : view;
  }
}

/** A page is on screen over the board (still growing out, or falling back). */
export function pageOverBoard(view: BoardView): boolean {
  return view.open && view.stage !== "out";
}

/** The board cannot be clicked or typed into: a page is over it, or is still leaving. */
export function boardInert(view: BoardView): boolean {
  return pageOverBoard(view);
}

/** Whose history ⌘Z steps: the board editor's while the board has the keys, else the page's. */
export function historyOwner(view: BoardView): "board" | "page" {
  return view.open && !pageOverBoard(view) ? "board" : "page";
}

/**
 * What the page layer over the board does. `painted` is the shown page's own
 * document on screen (not the one a swap is still holding): until then the
 * layer stays invisible and the tile's picture on the board stands in, so a
 * zoom never shows a blank frame or the page before. A page that was never
 * revealed has nothing to fall back with.
 */
export type LayerPose = "hidden" | "waiting" | "grow" | "shown" | "fall";

export function layerPose(stage: ZoomStage, painted: boolean): LayerPose {
  switch (stage) {
    case "out":
      return "hidden";
    case "in":
      return painted ? "grow" : "waiting";
    case "zoomed":
      return "shown";
    case "leaving":
      return painted ? "fall" : "hidden";
  }
}
