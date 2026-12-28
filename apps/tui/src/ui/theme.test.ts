import { describe, expect, it } from "vitest";

import { followTerminal, isLight, paint } from "./theme.js";

const NIGHT = { background: { r: 20, g: 20, b: 20 }, foreground: { r: 230, g: 230, b: 230 } };
const PAPER = { background: { r: 250, g: 244, b: 236 }, foreground: { r: 87, g: 82, b: 121 } };

describe("followTerminal", () => {
  it("repaints for the ground the terminal reports", () => {
    followTerminal(NIGHT);
    const dark = paint.band("hello");
    followTerminal(PAPER);
    expect(isLight()).toBe(true);
    expect(paint.band("hello")).not.toBe(dark);
    followTerminal(NIGHT);
    expect(paint.band("hello")).toBe(dark);
  });

  it("carries a ground on behind a label with its own", () => {
    followTerminal(NIGHT);
    const [open] = paint.band("·").split("·");
    expect(paint.band(`${paint.chip("mode")} model`).split(open!)).toHaveLength(3);
  });

  it("leaves grounds away when the terminal says nothing", () => {
    followTerminal({});
    expect(paint.band("hello")).toBe("hello");
    expect(paint.muted("hello")).toContain("\x1b[2m");
  });
});
