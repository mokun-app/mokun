import { describe, expect, it } from "vitest";
import {
  INSPECTOR_RAIL_WIDTH,
  inspectorRailPossible,
  resolveShellLayoutWithRail
} from "./inspector-rail.js";
import { resolveShellLayout, type ShellLayoutInput } from "./shell-layout.js";

const base: ShellLayoutInput = {
  windowWidth: 1600,
  inspectorMode: "auto",
  surface: "chat",
  supportsInspector: true,
  inspectorHasContent: true,
  sidebarMode: "auto",
  companion: "none"
};

describe("resolveShellLayoutWithRail", () => {
  it("shows no rail while the column fits", () => {
    const railed = resolveShellLayoutWithRail(base);
    expect(railed.railWidth).toBe(0);
    expect(railed.layout).toEqual(resolveShellLayout(base));
    expect(railed.layout.showsRightInspector).toBe(true);
  });

  it("keeps a rail where a Canvas retires the chat inspector", () => {
    const input: ShellLayoutInput = { ...base, companion: "canvas", inspectorMode: "shown" };
    expect(resolveShellLayout(input).showsRightInspector).toBe(false);
    const railed = resolveShellLayoutWithRail(input);
    expect(railed.railWidth).toBe(INSPECTOR_RAIL_WIDTH);
    expect(railed.layout.showsRightInspector).toBe(false);
  });

  it("resolves the rest of the shell against the window minus the rail", () => {
    const input: ShellLayoutInput = { ...base, companion: "browser", windowWidth: 1000 };
    const railed = resolveShellLayoutWithRail(input);
    expect(railed.railWidth).toBe(48);
    expect(railed.layout).toEqual(resolveShellLayout({ ...input, windowWidth: 952 }));
  });

  it("keeps a rail in a window too narrow for the column", () => {
    const railed = resolveShellLayoutWithRail({
      ...base,
      windowWidth: 700,
      inspectorMode: "shown"
    });
    expect(railed.railWidth).toBe(48);
    expect(railed.layout.showsRightInspector).toBe(false);
    expect(railed.layout.middleWidth + railed.layout.leftWidth).toBe(652);
  });

  it("shows no rail when the inspector is hidden", () => {
    expect(
      resolveShellLayoutWithRail({ ...base, windowWidth: 700, inspectorMode: "hidden" }).railWidth
    ).toBe(0);
  });

  it("shows no rail for an auto inspector with nothing to show, but one for a forced one", () => {
    const narrow = { ...base, windowWidth: 700, inspectorHasContent: false };
    expect(resolveShellLayoutWithRail(narrow).railWidth).toBe(0);
    expect(resolveShellLayoutWithRail({ ...narrow, inspectorMode: "shown" }).railWidth).toBe(48);
  });

  it("offers no rail where the surface has no inspector", () => {
    expect(inspectorRailPossible({ ...base, supportsInspector: false })).toBe(false);
  });
});
