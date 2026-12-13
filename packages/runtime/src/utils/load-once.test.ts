import { describe, expect, it, vi } from "vitest";

import { loadOnce } from "./load-once.js";

describe("loadOnce", () => {
  it("builds the value on the first call only and keeps it", () => {
    const load = vi.fn(() => ({ answer: 42 }));
    const value = loadOnce(load);
    expect(load).not.toHaveBeenCalled();

    expect(value().answer).toBe(42);
    expect(value()).toBe(value());
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("tries again after a failed load", () => {
    const load = vi
      .fn<() => string>()
      .mockImplementationOnce(() => {
        throw new Error("not installed");
      })
      .mockReturnValue("ready");
    const value = loadOnce(load);
    expect(() => value()).toThrow("not installed");
    expect(value()).toBe("ready");
  });
});
