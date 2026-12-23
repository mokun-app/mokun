import { describe, expect, it } from "vitest";

import { RunSlots } from "./sub-agent-run-slots.js";

describe("RunSlots", () => {
  it("passes the slot on when the run it woke is cancelled before it resumes", async () => {
    const slots = new RunSlots();
    const never = new AbortController().signal;
    const stopped = new AbortController();
    await slots.acquire(1, never);
    const first = slots.acquire(1, stopped.signal);
    let secondStarted = false;
    void slots.acquire(1, never).then((held) => {
      secondStarted = held;
    });

    slots.release();
    stopped.abort();

    await expect(first).resolves.toBe(false);
    await new Promise((resolve) => setImmediate(resolve));
    expect(secondStarted).toBe(true);
  });
});
