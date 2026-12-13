import { describe, expect, it, vi } from "vitest";
import { createWorkspaceFileEvents } from "./workspace-file-events.js";

describe("createWorkspaceFileEvents", () => {
  it("delivers events to current subscribers only", () => {
    const events = createWorkspaceFileEvents();
    const first = vi.fn();
    const second = vi.fn();
    const stop = events.subscribe(first);
    events.subscribe(second);
    events.emit({ kind: "deleted", path: "a.ts" });
    stop();
    events.emit({ kind: "renamed", from: "b.ts", to: "c.ts" });
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(2);
    expect(second).toHaveBeenLastCalledWith({ kind: "renamed", from: "b.ts", to: "c.ts" });
  });
});
