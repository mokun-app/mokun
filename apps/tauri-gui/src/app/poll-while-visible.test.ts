// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { pollWhileVisible } from "./poll-while-visible.js";

function setHidden(hidden: boolean): void {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
  document.dispatchEvent(new Event("visibilitychange"));
}

describe("pollWhileVisible", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    setHidden(false);
    vi.useRealTimers();
  });

  it("ticks on the interval, rests while hidden and ticks at once when shown", () => {
    const tick = vi.fn();
    const stop = pollWhileVisible(tick, 4_000);
    vi.advanceTimersByTime(8_000);
    expect(tick).toHaveBeenCalledTimes(2);

    setHidden(true);
    vi.advanceTimersByTime(20_000);
    expect(tick).toHaveBeenCalledTimes(2);

    setHidden(false);
    expect(tick).toHaveBeenCalledTimes(3);
    vi.advanceTimersByTime(4_000);
    expect(tick).toHaveBeenCalledTimes(4);
    stop();
  });

  it("does not start while hidden and stops for good on cleanup", () => {
    setHidden(true);
    const tick = vi.fn();
    const stop = pollWhileVisible(tick, 4_000);
    vi.advanceTimersByTime(10_000);
    expect(tick).not.toHaveBeenCalled();

    setHidden(false);
    stop();
    vi.advanceTimersByTime(10_000);
    setHidden(true);
    setHidden(false);
    expect(tick).toHaveBeenCalledTimes(1);
  });
});
