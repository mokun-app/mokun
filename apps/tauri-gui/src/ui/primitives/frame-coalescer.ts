/**
 * Per-frame write coalescing: any number of `push`es between two animation
 * frames collapse into one `apply` of the last value. For high-rate sources
 * (pointer moves, window resize) whose consumer only needs the value that is
 * current when the frame paints.
 */

export interface FrameScheduler {
  request: (callback: () => void) => number;
  cancel: (id: number) => void;
}

/** The browser's frames; without them (SSR, bare test hosts) work runs at once. */
export const browserFrames: FrameScheduler = {
  request: (callback) => {
    if (typeof requestAnimationFrame !== "function") {
      callback();
      return 0;
    }
    return requestAnimationFrame(callback);
  },
  cancel: (id) => {
    if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(id);
  }
};

export interface FrameCoalescer<T> {
  /** Remember `value`; it is applied on the next frame unless a later one replaces it. */
  push: (value: T) => void;
  /** Apply the pending value now, if any. */
  flush: () => void;
  /** Drop the pending value without applying it. */
  cancel: () => void;
}

export function createFrameCoalescer<T>(
  apply: (value: T) => void,
  frames: FrameScheduler = browserFrames
): FrameCoalescer<T> {
  let pending: { value: T } | null = null;
  let frameId: number | null = null;
  const drop = (): void => {
    if (frameId !== null) frames.cancel(frameId);
    frameId = null;
    pending = null;
  };
  const flush = (): void => {
    const next = pending;
    drop();
    if (next) apply(next.value);
  };
  return {
    push: (value) => {
      pending = { value };
      // A synchronous scheduler runs the callback before `request` returns.
      if (frameId === null) {
        frameId = -1;
        const id = frames.request(() => {
          frameId = null;
          flush();
        });
        if (frameId === -1) frameId = id;
      }
    },
    flush,
    cancel: drop
  };
}
