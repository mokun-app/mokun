import { describe, expect, it } from "vitest";
import {
  dragRect,
  nextClickCount,
  pointerButton,
  pointerModifiers
} from "./browser-pane-pointer.js";

const mods = { shiftKey: false, ctrlKey: false, altKey: false, metaKey: false };

describe("pointer mapping", () => {
  it("sends the real button, middle included", () => {
    expect(pointerButton(0)).toBe("left");
    expect(pointerButton(1)).toBe("middle");
    expect(pointerButton(2)).toBe("right");
  });

  it("lists the held modifiers by Playwright name", () => {
    expect(pointerModifiers(mods)).toBeUndefined();
    expect(pointerModifiers({ ...mods, ctrlKey: true, shiftKey: true })).toEqual([
      "Control",
      "Shift"
    ]);
  });

  it("counts multi-clicks by time, place and button", () => {
    const first = nextClickCount(null, { at: 0, x: 10, y: 10, button: "left" });
    expect(first.count).toBe(1);
    const second = nextClickCount(first, { at: 200, x: 12, y: 10, button: "left" });
    expect(second.count).toBe(2);
    expect(nextClickCount(second, { at: 300, x: 12, y: 10, button: "left" }).count).toBe(3);
    expect(nextClickCount(second, { at: 900, x: 12, y: 10, button: "left" }).count).toBe(1);
    expect(nextClickCount(second, { at: 300, x: 80, y: 10, button: "left" }).count).toBe(1);
    expect(nextClickCount(second, { at: 300, x: 12, y: 10, button: "middle" }).count).toBe(1);
  });

  it("spans a rectangle from any two corners and ignores specks", () => {
    expect(dragRect({ x: 50, y: 40 }, { x: 10, y: 90 })).toEqual({
      x: 10,
      y: 40,
      width: 40,
      height: 50
    });
    expect(dragRect({ x: 0, y: 0 }, { x: 3, y: 40 }, 8)).toBeNull();
  });
});
