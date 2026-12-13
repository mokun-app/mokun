import { describe, expect, it } from "vitest";
import { DEVTOOLS_DRAWER_HEIGHT } from "./BrowserDevtoolsDrawer.js";
import { DOCK_MARGIN, dockPlacement } from "./browser-agent-dock.js";

describe("dockPlacement", () => {
  const target = (y: number) => ({ x: 100, y, width: 80, height: 30 });

  it("sits at the bottom while the target is elsewhere", () => {
    expect(dockPlacement(target(100), 600, false)).toEqual({ side: "bottom", offset: DOCK_MARGIN });
    expect(dockPlacement(null, 600, false).side).toBe("bottom");
  });

  it("moves to the top when it would cover the target", () => {
    expect(dockPlacement(target(540), 600, false)).toEqual({ side: "top", offset: DOCK_MARGIN });
  });

  it("sits above an open DevTools drawer, and judges the target against that spot", () => {
    expect(dockPlacement(target(100), 600, true)).toEqual({
      side: "bottom",
      offset: DEVTOOLS_DRAWER_HEIGHT + DOCK_MARGIN
    });
    // Free at the very bottom, but under the drawer's dock spot.
    expect(dockPlacement(target(380), 600, true).side).toBe("top");
  });

  it("keeps the drawer inset within the drawer's own cap on a short page", () => {
    expect(dockPlacement(null, 200, true).offset).toBe(140 + DOCK_MARGIN);
  });
});
