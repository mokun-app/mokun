import { describe, expect, it, vi } from "vitest";

import { RunLifecycle, type RunLifecycleDeps } from "./orchestrator-run-lifecycle.js";
import { whenStopHooksSettled } from "./phases/finalize-turn-stop-hook.js";

vi.mock("./phases/finalize-turn-stop-hook.js", () => ({
  whenStopHooksSettled: vi.fn(async () => undefined)
}));

function lifecycleWith(overrides: Partial<RunLifecycleDeps> = {}) {
  const run = Promise.withResolvers<string>();
  const controller = new AbortController();
  const deps: RunLifecycleDeps = {
    beginRun: vi.fn(),
    runLoop: vi.fn(() => run.promise),
    abortSignal: () => controller.signal,
    abortRun: vi.fn(() => controller.abort()),
    ...overrides
  };
  return { lifecycle: new RunLifecycle(deps), deps, run, controller };
}

const execute = (lifecycle: RunLifecycle) => lifecycle.execute("hello", undefined, "main", []);

describe("RunLifecycle", () => {
  it("refuses a second run while one is active, before it records anything", async () => {
    const { lifecycle, deps } = lifecycleWith();
    for (const status of ["thinking", "running"] as const) {
      lifecycle.setStatus(status);
      await expect(execute(lifecycle)).rejects.toThrow(`status: ${status}`);
    }
    expect(deps.beginRun).not.toHaveBeenCalled();
    expect(deps.runLoop).not.toHaveBeenCalled();
  });

  it("returns to idle and starts no loop when recording the submit fails", async () => {
    const { lifecycle, deps } = lifecycleWith({
      beginRun: () => {
        lifecycle.setStatus("thinking");
        throw new Error("boom");
      }
    });
    await expect(execute(lifecycle)).rejects.toThrow("boom");
    expect(lifecycle.status).toBe("idle");
    expect(deps.runLoop).not.toHaveBeenCalled();
  });

  it("settles a cancelled run only once that run has unwound", async () => {
    const { lifecycle, deps, run, controller } = lifecycleWith();
    const result = execute(lifecycle);
    lifecycle.cancel();
    expect(deps.abortRun).toHaveBeenCalledOnce();
    expect(controller.signal.aborted).toBe(true);

    let settled = false;
    const settling = lifecycle.whenCancelledRunSettled().then(() => (settled = true));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(settled).toBe(false);

    run.reject(new Error("aborted"));
    await expect(result).rejects.toThrow("aborted");
    await settling;
    expect(settled).toBe(true);
  });

  it("keeps waiting for the stopped run's hooks after a Stop with no run in flight", async () => {
    let signal: AbortSignal | undefined = new AbortController().signal;
    const stopped = signal;
    const { lifecycle } = lifecycleWith({ abortSignal: () => signal, abortRun: () => {} });
    lifecycle.cancel();
    signal = undefined;
    lifecycle.cancel();
    await lifecycle.whenCancelledRunSettled();
    expect(whenStopHooksSettled).toHaveBeenLastCalledWith(stopped);
  });

  it("resolves at once when nothing was cancelled", async () => {
    const { lifecycle } = lifecycleWith();
    void execute(lifecycle);
    await expect(lifecycle.whenCancelledRunSettled()).resolves.toBeUndefined();
  });
});
