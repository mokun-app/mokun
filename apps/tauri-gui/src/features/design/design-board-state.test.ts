import { describe, expect, it } from "vitest";
import { readDesignBoard } from "./design-board-state.js";

describe("readDesignBoard", () => {
  it("reads the board file and counts what is gone and what was left off", () => {
    expect(
      readDesignBoard({
        kind: "ok",
        id: "1",
        result: {
          success: true,
          path: "library/.design-board/board.html",
          missing: ["a", "b"],
          omitted: 3,
          hidden: ["chat-1/artifacts/shop/draft.html"],
          flows: {
            tiles: ["chat-1/artifacts/shop/home.html", 7],
            arrows: [{ from: "a", to: "b" }, { from: "a" }, "x"]
          }
        }
      })
    ).toEqual({
      status: "ready",
      path: "library/.design-board/board.html",
      missing: 2,
      omitted: 3,
      hidden: 1,
      flows: { tiles: ["chat-1/artifacts/shop/home.html"], arrows: [{ from: "a", to: "b" }] }
    });
  });

  it("fails on a transport error, a refused call and an answer without a path", () => {
    expect(readDesignBoard({ kind: "transportError", id: "1", message: "x" })).toEqual({
      status: "failed"
    });
    expect(
      readDesignBoard({ kind: "ok", id: "1", result: { success: false, error: "no" } })
    ).toEqual({ status: "failed" });
    expect(readDesignBoard({ kind: "ok", id: "1", result: { success: true } })).toEqual({
      status: "failed"
    });
  });
});
