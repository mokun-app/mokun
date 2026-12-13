import type { CSSProperties } from "react";

/** Set by `MainShell` on the middle column: `ShellLayout.windowAxisOffset` in px. */
export const WINDOW_AXIS_OFFSET_VAR = "--cx-window-axis-offset";

/**
 * A width-capped column centered on the window axis (Swift
 * `windowAxisCentered`) instead of its own container, so it lines up with the
 * window-centered mode switch. It shifts only as far as it still fits: `100%`
 * in `left` is the container width, the same one its own width is capped in.
 */
export function windowAxisColumnStyle(maxWidth: number): CSSProperties {
  const slack = `max(0px, (100% - ${maxWidth}px) / 2)`;
  return {
    width: "100%",
    maxWidth,
    marginLeft: "auto",
    marginRight: "auto",
    position: "relative",
    left: `clamp(-1 * ${slack}, var(${WINDOW_AXIS_OFFSET_VAR}, 0px), ${slack})`
  };
}
