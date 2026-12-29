import { describe, expect, it } from "vitest";

import { Cover } from "./boxes.js";

describe("a box over the screen", () => {
  const clicks: number[] = [];
  const cover = new Cover({
    render: (width) => ["x".repeat(width)],
    invalidate: () => {},
    handleMouse: (event) => void clicks.push(event.x)
  });

  it("leaves its rows blank beside it", () => {
    const [row] = cover.render(100);
    expect(row).toBe(`${" ".repeat(10)}${"x".repeat(80)}${" ".repeat(10)}`);
  });

  it("takes the mouse in its own columns only", () => {
    cover.render(100);
    for (const x of [4, 12]) cover.handleMouse({ type: "click", x } as never);
    expect(clicks).toEqual([2]);
  });
});
