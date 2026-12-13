import { describe, expect, it, vi } from "vitest";

import {
  CooperativeSlice,
  runCooperatively,
  runSteps,
  type CooperativeSteps
} from "./cooperative-slice.js";

function spin(ms: number): void {
  const end = performance.now() + ms;
  while (performance.now() < end) {
    // busy wait: stands in for a CPU-bound scan step
  }
}

describe("CooperativeSlice", () => {
  it("lets a quick loop run to the end without yielding", async () => {
    const slice = new CooperativeSlice(1_000);
    let yields = 0;
    for (let step = 0; step < 10_000; step++) {
      if (slice.expired()) {
        yields++;
        await slice.yield();
      }
    }
    expect(yields).toBe(0);
  });

  it("lets timers run during a long loop", async () => {
    const slice = new CooperativeSlice(10);
    let ticks = 0;
    const ticker = setInterval(() => ticks++, 1);
    let yields = 0;
    for (let step = 0; step < 400; step++) {
      spin(0.5);
      if (slice.expired()) {
        yields++;
        await slice.yield();
      }
    }
    clearInterval(ticker);
    // ~200 ms of work in 10 ms slices; without yields the interval never fires.
    expect(yields).toBeGreaterThan(3);
    expect(ticks).toBeGreaterThan(3);
  });

  it("starts a fresh slice after yielding", async () => {
    const slice = new CooperativeSlice(5);
    spin(8);
    let expired = false;
    for (let i = 0; i < 64; i++) expired = slice.expired();
    expect(expired).toBe(true);
    await slice.yield();
    for (let i = 0; i < 64; i++) expired = slice.expired();
    expect(expired).toBe(false);
  });
});

/** A loop of `count` steps, each costing `stepMs`, that returns how many it ran. */
function* spinSteps(count: number, stepMs: number): CooperativeSteps<number> {
  for (let step = 0; step < count; step++) {
    spin(stepMs);
    yield;
  }
  return count;
}

describe("cooperative steps", () => {
  it("returns the loop's result from both drivers", async () => {
    expect(runSteps(spinSteps(5, 0))).toBe(5);
    expect(await runCooperatively(spinSteps(5, 0), new CooperativeSlice())).toBe(5);
  });

  it("does not hand the event loop back while the loop is quicker than the slice", async () => {
    const slice = new CooperativeSlice(1_000);
    const yielded = vi.spyOn(slice, "yield");
    await runCooperatively(spinSteps(2_000, 0), slice);
    expect(yielded).not.toHaveBeenCalled();
  });

  it("lets timers run between the steps of a slow loop", async () => {
    let ticks = 0;
    const ticker = setInterval(() => ticks++, 1);
    const slice = new CooperativeSlice(10);
    const yielded = vi.spyOn(slice, "yield");
    // 200 steps of 1 ms: 200 ms of work that never leaves the thread without the driver.
    await runCooperatively(spinSteps(200, 1), slice);
    clearInterval(ticker);
    expect(yielded.mock.calls.length).toBeGreaterThan(3);
    expect(ticks).toBeGreaterThan(3);
  });

  it("surfaces an error thrown inside a step", async () => {
    function* failing(): CooperativeSteps<never> {
      yield;
      throw new Error("bad step");
    }
    await expect(runCooperatively(failing(), new CooperativeSlice())).rejects.toThrow("bad step");
    expect(() => runSteps(failing())).toThrow("bad step");
  });
});
