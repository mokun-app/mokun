import { describe, expect, it, vi } from "vitest";
import {
  crashFrames,
  hardShutdown,
  registerHardShutdownHook,
  safeErrorMessage
} from "./hard-shutdown.js";

describe("safeErrorMessage", () => {
  it("formats Error without stack", () => {
    expect(safeErrorMessage(new TypeError("boom"))).toBe("TypeError: boom");
  });

  it("stringifies non-errors", () => {
    expect(safeErrorMessage(42)).toBe("42");
  });
});

describe("crashFrames", () => {
  it("names where an error was raised, in a few lines", () => {
    const frames = crashFrames(new Error("write failed\nwith a second line"));
    expect(frames[0]).toContain("hard-shutdown.test.ts");
    expect(frames.length).toBeLessThanOrEqual(6);
  });

  it("leaves a stack overflow and a thrown value alone", () => {
    expect(crashFrames(new RangeError("Maximum call stack size exceeded"))).toEqual([]);
    expect(crashFrames("gone")).toEqual([]);
  });
});

describe("hardShutdown", () => {
  it("runs registered hooks once", () => {
    const hook = vi.fn();
    registerHardShutdownHook(hook);
    const write = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const exit = vi.spyOn(process, "exit").mockImplementation((() => {}) as never);

    hardShutdown("test reason", 2);

    expect(write).toHaveBeenCalledWith("[gui-server] test reason\n");
    expect(hook).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(2);

    write.mockRestore();
    exit.mockRestore();
  });
});
