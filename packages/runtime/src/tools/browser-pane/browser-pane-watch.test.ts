import { afterEach, describe, expect, it, vi } from "vitest";
import { BrowserPaneWatch } from "./browser-pane-watch.js";

describe("BrowserPaneWatch", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("is watched from the first poll until the grace after the last one", async () => {
    vi.useFakeTimers();
    const changes: boolean[] = [];
    const watch = new BrowserPaneWatch(2_000, (watched) => changes.push(watched));
    watch.begin();
    watch.begin(); // a second client
    watch.end();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(watch.isWatched).toBe(true); // one poll still open
    watch.end();
    await vi.advanceTimersByTimeAsync(1_999);
    watch.begin(); // re-asked within the grace: no flicker
    watch.end();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(watch.isWatched).toBe(false);
    expect(changes).toEqual([true, false]);
  });

  it("stays quiet after dispose", async () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    const watch = new BrowserPaneWatch(2_000, onChange);
    watch.begin();
    watch.end();
    watch.dispose();
    await vi.advanceTimersByTimeAsync(5_000);
    watch.begin();
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});
