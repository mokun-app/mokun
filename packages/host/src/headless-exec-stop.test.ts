import { EventEmitter } from "node:events";

import { describe, expect, it, vi } from "vitest";

import { watchExecStop } from "./headless-exec-stop.js";

function watch() {
  const source = new EventEmitter();
  const stdout = new EventEmitter();
  const force = vi.fn();
  const endBy = vi.fn();
  return { source, stdout, force, endBy, stop: watchExecStop(force, source, stdout, endBy) };
}

describe("stopping mokun exec from outside", () => {
  it("asks the run to end on the first signal and forces it on the second", () => {
    const { source, force, stop } = watch();
    expect(stop.exitCode()).toBeUndefined();
    source.emit("SIGINT");
    expect(stop.signal.aborted).toBe(true);
    expect(stop.exitCode()).toBe(130);
    expect(force).not.toHaveBeenCalled();
    source.emit("SIGINT");
    expect(force).toHaveBeenCalledOnce();
    expect(source.listenerCount("SIGINT")).toBe(0);
  });

  it("ends the process by the signal it got, after the exit hooks set before", () => {
    const { source, endBy, stop } = watch();
    source.emit("SIGTERM");
    stop.release();
    expect(endBy).not.toHaveBeenCalled();
    source.emit("exit");
    expect(endBy).toHaveBeenCalledExactlyOnceWith("SIGTERM");
  });

  it("leaves a run nobody stopped to its own exit code", () => {
    const { source, endBy, stop } = watch();
    stop.release();
    source.emit("exit");
    expect(endBy).not.toHaveBeenCalled();
    expect(source.listenerCount("SIGTERM")).toBe(0);
  });

  it("takes a reader that left for a stop, however often a write fails", () => {
    const { stdout, force, stop } = watch();
    stdout.emit("error", new Error("write EPIPE"));
    stdout.emit("error", new Error("write EPIPE"));
    expect(stop.signal.aborted).toBe(true);
    expect(stop.exitCode()).toBe(141);
    expect(force).not.toHaveBeenCalled();
  });
});
