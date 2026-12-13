import { describe, expect, it, vi } from "vitest";

import { IdleReaper, type IdleTimers } from "./idle-reaper.js";

/** A clock that only moves when the test fires the pending timer. */
function fakeTimers(): IdleTimers & { pending(): { ms: number } | undefined; fire(): void } {
  let next: { id: number; ms: number; callback: () => void } | undefined;
  let counter = 0;
  return {
    set(callback, ms) {
      next = { id: ++counter, ms, callback };
      return next.id;
    },
    clear(handle) {
      if (next?.id === handle) next = undefined;
    },
    pending: () => next,
    fire() {
      const due = next;
      next = undefined;
      due?.callback();
    }
  };
}

function setup(options: { grace?: number | undefined; busy?: () => boolean } = {}) {
  const timers = fakeTimers();
  const reap = vi.fn();
  const reaper = new IdleReaper(
    {
      graceMs: () => ("grace" in options ? options.grace : 40_000),
      isBusy: options.busy ?? (() => false),
      reap
    },
    timers
  );
  return { timers, reap, reaper };
}

describe("IdleReaper", () => {
  it("reaps a started server once its grace passes", () => {
    const { timers, reap, reaper } = setup();
    reaper.start();
    expect(timers.pending()?.ms).toBe(40_000);
    timers.fire();
    expect(reap).toHaveBeenCalledTimes(1);
    expect(timers.pending()).toBeUndefined();
  });

  it("keeps the server while a request is in flight and re-arms when it ends", async () => {
    const { timers, reap, reaper } = setup();
    reaper.start();
    let finish!: () => void;
    const running = reaper.track(() => new Promise<void>((resolve) => (finish = resolve)));
    expect(timers.pending()).toBeUndefined();
    finish();
    await running;
    expect(timers.pending()?.ms).toBe(40_000);
    expect(reap).not.toHaveBeenCalled();
  });

  it("does not reap a server that reports unfinished work", () => {
    let busy = true;
    const { timers, reap, reaper } = setup({ busy: () => busy });
    reaper.start();
    timers.fire();
    expect(reap).not.toHaveBeenCalled();
    expect(timers.pending()).toBeDefined();
    busy = false;
    timers.fire();
    expect(reap).toHaveBeenCalledTimes(1);
  });

  it("sets no timer before a start was measured, and none after cancel", async () => {
    const unmeasured = setup({ grace: undefined });
    unmeasured.reaper.start();
    expect(unmeasured.timers.pending()).toBeUndefined();

    const { timers, reaper } = setup();
    reaper.start();
    reaper.cancel();
    expect(timers.pending()).toBeUndefined();
    await reaper.track(async () => undefined);
    expect(timers.pending()).toBeUndefined();
  });
});
