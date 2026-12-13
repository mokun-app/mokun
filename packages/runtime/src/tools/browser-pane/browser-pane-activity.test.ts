import { describe, expect, it, vi } from "vitest";
import { BrowserPaneAgentActivity } from "./browser-pane-activity.js";

describe("BrowserPaneAgentActivity", () => {
  it("announces the first start and the last finish of overlapping work", async () => {
    const seen: boolean[] = [];
    const activity: BrowserPaneAgentActivity = new BrowserPaneAgentActivity(() =>
      seen.push(activity.acting)
    );
    let release!: () => void;
    const slow = activity.track(() => new Promise<void>((resolve) => (release = resolve)));
    await activity.track(async () => undefined);
    expect(activity.acting).toBe(true);
    release();
    await slow;
    expect(activity.acting).toBe(false);
    expect(seen).toEqual([true, false]);
  });

  it("finishes when the work fails and passes the failure on", async () => {
    const onChange = vi.fn();
    const activity = new BrowserPaneAgentActivity(onChange);
    await expect(
      activity.track(async () => {
        throw new Error("page gone");
      })
    ).rejects.toThrow("page gone");
    expect(activity.acting).toBe(false);
    expect(onChange).toHaveBeenCalledTimes(2);
  });
});
