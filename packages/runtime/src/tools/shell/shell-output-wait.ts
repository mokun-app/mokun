/**
 * Long-poll rendezvous for a task's readers. `appendBoundedShellOutput` and
 * the settle path wake the waiters of a task; a reader asks for "tell me when
 * `ready()` holds, or after `waitMs`" instead of polling on a timer.
 */

const waiters = new WeakMap<object, Set<() => void>>();

/** Wake everyone waiting on `task` (new output, or the task settled). */
export function notifyShellOutput(task: object): void {
  const set = waiters.get(task);
  if (!set) return;
  for (const wake of [...set]) wake();
}

/**
 * Resolves as soon as `ready()` is true, or when `waitMs` passes, or when
 * `signal` aborts — whichever comes first. Never rejects.
 */
export function waitForShellChange(
  task: object,
  ready: () => boolean,
  waitMs: number,
  signal?: AbortSignal
): Promise<void> {
  if (waitMs <= 0 || ready() || signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const set = waiters.get(task) ?? new Set<() => void>();
    waiters.set(task, set);
    const done = (): void => {
      clearTimeout(timer);
      set.delete(wake);
      if (set.size === 0) waiters.delete(task);
      signal?.removeEventListener("abort", done);
      resolve();
    };
    const wake = (): void => {
      if (ready()) done();
    };
    const timer = setTimeout(done, waitMs);
    set.add(wake);
    signal?.addEventListener("abort", done, { once: true });
  });
}
