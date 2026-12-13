import { describe, expect, it, vi } from "vitest";
import { hardShutdown, registerHardShutdownHook, safeErrorMessage } from "./hard-shutdown.js";

describe("safeErrorMessage", () => {
  it("formats Error without stack", () => {
    expect(safeErrorMessage(new TypeError("boom"))).toBe("TypeError: boom");
  });

  it("stringifies non-errors", () => {
    expect(safeErrorMessage(42)).toBe("42");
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
