import { describe, expect, it, vi } from "vitest";
import { createFrameCoalescer, type FrameScheduler } from "./frame-coalescer.js";

/** A hand-driven frame clock: callbacks wait until `tick()`. */
function fakeFrames(): FrameScheduler & { tick: () => void; queued: () => number } {
  let nextId = 1;
  const queue = new Map<number, () => void>();
  return {
    request: (callback) => {
      const id = nextId++;
      queue.set(id, callback);
      return id;
    },
    cancel: (id) => {
      queue.delete(id);
    },
    tick: () => {
      const due = [...queue.values()];
      queue.clear();
      for (const callback of due) callback();
    },
    queued: () => queue.size
  };
}

describe("createFrameCoalescer", () => {
  it("applies only the last of several pushes, once per frame", () => {
    const frames = fakeFrames();
    const apply = vi.fn();
    const coalescer = createFrameCoalescer<number>(apply, frames);
    coalescer.push(10);
    coalescer.push(20);
    coalescer.push(30);
    expect(apply).not.toHaveBeenCalled();
    expect(frames.queued()).toBe(1);
    frames.tick();
    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply).toHaveBeenCalledWith(30);
    frames.tick();
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it("schedules a fresh frame for the next burst", () => {
    const frames = fakeFrames();
    const apply = vi.fn();
    const coalescer = createFrameCoalescer<number>(apply, frames);
    coalescer.push(1);
    frames.tick();
    coalescer.push(2);
    coalescer.push(3);
    frames.tick();
    expect(apply.mock.calls).toEqual([[1], [3]]);
  });

  it("flush applies the pending value immediately and retires the frame", () => {
    const frames = fakeFrames();
    const apply = vi.fn();
    const coalescer = createFrameCoalescer<number>(apply, frames);
    coalescer.push(5);
    coalescer.flush();
    expect(apply).toHaveBeenCalledWith(5);
    expect(frames.queued()).toBe(0);
    coalescer.flush();
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it("cancel drops the pending value", () => {
    const frames = fakeFrames();
    const apply = vi.fn();
    const coalescer = createFrameCoalescer<number>(apply, frames);
    coalescer.push(5);
    coalescer.cancel();
    frames.tick();
    expect(apply).not.toHaveBeenCalled();
  });

  it("applies at once on a scheduler that runs callbacks synchronously", () => {
    const apply = vi.fn();
    const coalescer = createFrameCoalescer<number>(apply, {
      request: (callback) => {
        callback();
        return 0;
      },
      cancel: () => {}
    });
    coalescer.push(1);
    coalescer.push(2);
    expect(apply.mock.calls).toEqual([[1], [2]]);
  });
});
