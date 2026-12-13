import { describe, expect, it } from "vitest";
import { WINDOW_AXIS_OFFSET_VAR, windowAxisColumnStyle } from "./window-axis.js";

describe("windowAxisColumnStyle", () => {
  it("centers the capped column and clamps the axis shift to its free space", () => {
    const style = windowAxisColumnStyle(880);
    expect(style).toMatchObject({
      width: "100%",
      maxWidth: 880,
      marginLeft: "auto",
      marginRight: "auto",
      position: "relative"
    });
    expect(style.left).toBe(
      `clamp(-1 * max(0px, (100% - 880px) / 2), var(${WINDOW_AXIS_OFFSET_VAR}, 0px), max(0px, (100% - 880px) / 2))`
    );
  });
});
