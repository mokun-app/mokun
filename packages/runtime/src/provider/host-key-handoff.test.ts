import { afterEach, describe, expect, it, vi } from "vitest";

import { HostKeyHandoff } from "./host-key-handoff.js";

afterEach(() => {
  vi.useRealTimers();
});

describe("HostKeyHandoff", () => {
  it("does not wait when no host announced keys", async () => {
    const handoff = new HostKeyHandoff(false);
    expect(handoff.isPending()).toBe(false);
    await expect(handoff.whenReceived(10)).resolves.toBeUndefined();
  });

  it("holds a submit until the host's settings hand-over arrives", async () => {
    vi.useFakeTimers();
    const handoff = new HostKeyHandoff(true);
    const settled = vi.fn();
    const waiting = handoff.whenReceived(60_000).then(settled);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(settled).not.toHaveBeenCalled();
    handoff.received();
    await waiting;
    expect(settled).toHaveBeenCalled();
    expect(handoff.isPending()).toBe(false);
  });

  it("stops waiting after the cap and does not hold later submits again", async () => {
    vi.useFakeTimers();
    const handoff = new HostKeyHandoff(true);
    const first = handoff.whenReceived(1_000);
    await vi.advanceTimersByTimeAsync(1_000);
    await first;
    expect(handoff.isPending()).toBe(true);

    const second = vi.fn();
    await handoff.whenReceived(1_000).then(second);
    expect(second).toHaveBeenCalled();
  });
});
