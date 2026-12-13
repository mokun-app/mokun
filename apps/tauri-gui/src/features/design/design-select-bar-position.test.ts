import { describe, expect, it } from "vitest";
import { SELECT_BAR_GAP, selectBarPosition } from "./design-select-bar-position.js";

const fitted = { left: 0, top: 0, width: 800, height: 600 };
const viewport = { width: 800, height: 600 };
const bar = { width: 300, height: 40 };

describe("selectBarPosition", () => {
  it("puts the bar above the element with the gap, at the element's left edge", () => {
    const at = selectBarPosition({
      rect: { x: 100, y: 200, width: 200, height: 50 },
      viewport,
      fitted,
      bar
    });
    expect(at).toEqual({ left: 100, top: 200 - SELECT_BAR_GAP - bar.height, side: "above" });
  });

  it("flips below the element when there is no room above", () => {
    const at = selectBarPosition({
      rect: { x: 100, y: 20, width: 200, height: 50 },
      viewport,
      fitted,
      bar
    });
    expect(at).toEqual({ left: 100, top: 20 + 50 + SELECT_BAR_GAP, side: "below" });
  });

  it("stays inside the page when the element sits at the right or bottom edge", () => {
    const at = selectBarPosition({
      rect: { x: 700, y: 560, width: 90, height: 40 },
      viewport,
      fitted,
      bar
    });
    expect(at.left).toBe(800 - SELECT_BAR_GAP - bar.width);
    expect(at.top).toBe(560 - SELECT_BAR_GAP - bar.height);
  });

  it("keeps the bar inside the page when an element fills it", () => {
    const at = selectBarPosition({
      rect: { x: 0, y: 0, width: 800, height: 600 },
      viewport,
      fitted,
      bar
    });
    expect(at.top).toBeGreaterThanOrEqual(SELECT_BAR_GAP);
    expect(at.top + bar.height).toBeLessThanOrEqual(600);
    expect(at.left).toBe(SELECT_BAR_GAP);
  });

  it("scales the element's box into the drawn page and follows its offset", () => {
    const at = selectBarPosition({
      rect: { x: 200, y: 300, width: 100, height: 40 },
      viewport: { width: 1600, height: 1200 },
      fitted: { left: 20, top: 10, width: 800, height: 600 },
      bar
    });
    // Half scale: the element starts at (20 + 100, 10 + 150).
    expect(at).toEqual({ left: 120, top: 160 - SELECT_BAR_GAP - bar.height, side: "above" });
  });

  it("pins a bar wider than the page to the page's left edge", () => {
    const at = selectBarPosition({
      rect: { x: 300, y: 300, width: 50, height: 20 },
      viewport,
      fitted: { left: 0, top: 0, width: 200, height: 600 },
      bar: { width: 400, height: 40 }
    });
    expect(at.left).toBe(SELECT_BAR_GAP);
  });
});
