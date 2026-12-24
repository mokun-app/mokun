import { describe, expect, it, vi } from "vitest";

import { ComposerItemTracker } from "./composer-item-tracker.js";

describe("ComposerItemTracker", () => {
  it("tells a listener when an item's own turn begins, once it unsubscribes no more", () => {
    const tracker = new ComposerItemTracker(() => []);
    const begun = vi.fn();
    const stop = tracker.onBegin(begun);
    tracker.begin("a");
    expect(begun).toHaveBeenCalledWith("a");
    stop();
    tracker.begin("b");
    expect(begun).toHaveBeenCalledTimes(1);
    expect(tracker.active).toBe(true);
  });

  it("keeps flushing when a begin listener throws", () => {
    const tracker = new ComposerItemTracker(() => []);
    tracker.onBegin(() => {
      throw new Error("listener failed");
    });
    expect(() => tracker.begin("a")).not.toThrow();
  });
});
