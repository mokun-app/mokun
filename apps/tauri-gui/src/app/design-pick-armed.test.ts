import { describe, expect, it } from "vitest";
import { BOARD_CLOSED } from "../features/design/design-board-zoom.js";
import { pickArmed } from "./use-design-stage.js";

const free = {
  shown: true,
  blocked: false,
  presenting: false,
  board: BOARD_CLOSED
};

describe("pickArmed", () => {
  it("is on while a page is shown and nothing locks or covers it", () => {
    expect(pickArmed(free)).toBe(true);
  });

  it("is off with no page, on a lock, and in Present, and back after", () => {
    expect(pickArmed({ ...free, shown: false })).toBe(false);
    expect(pickArmed({ ...free, blocked: true })).toBe(false);
    expect(pickArmed({ ...free, presenting: true })).toBe(false);
    expect(pickArmed({ ...free })).toBe(true);
  });

  it("over a board only the zoomed-into tile takes picks", () => {
    const board = { open: true, from: null };
    expect(pickArmed({ ...free, board: { ...board, stage: "out" } })).toBe(false);
    expect(pickArmed({ ...free, board: { ...board, stage: "in" } })).toBe(false);
    expect(pickArmed({ ...free, board: { ...board, stage: "zoomed" } })).toBe(true);
    expect(pickArmed({ ...free, board: { ...board, stage: "leaving" } })).toBe(false);
  });
});
