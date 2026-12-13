import { describe, expect, it } from "vitest";
import { resolveDock, type DockKind } from "./composer-dock.js";

const set = (...kinds: DockKind[]): Set<DockKind> => new Set(kinds);

describe("resolveDock", () => {
  it("shows nothing when nothing waits", () => {
    expect(resolveDock(set())).toEqual({ order: [], active: null, tabs: [] });
  });

  it("opens permission before a question before notices", () => {
    const all = set("error", "provider", "offline", "input", "permission");
    expect(resolveDock(all).order).toEqual(["permission", "input", "offline", "provider", "error"]);
    expect(resolveDock(all).active).toBe("permission");
    expect(resolveDock(set("provider", "error")).active).toBe("provider");
    expect(resolveDock(set("error", "offline")).active).toBe("offline");
  });

  it("keeps the plan below every ask and notice", () => {
    expect(resolveDock(set("plan", "error", "input")).order).toEqual(["input", "error", "plan"]);
    expect(resolveDock(set("plan")).active).toBe("plan");
  });

  it("turns every other kind into a header tab, in priority order", () => {
    expect(resolveDock(set("permission", "offline", "error")).tabs).toEqual(["offline", "error"]);
  });

  it("opens the tab the user picked while it is still present", () => {
    const present = set("permission", "offline");
    expect(resolveDock(present, "offline")).toMatchObject({
      active: "offline",
      tabs: ["permission"]
    });
  });

  it("falls back to the top item once the picked kind is gone", () => {
    expect(resolveDock(set("permission"), "offline").active).toBe("permission");
  });
});
