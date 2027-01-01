import { describe, expect, it, vi } from "vitest";
import { folderIntoCode } from "./use-app-surfaces.js";

describe("Open folder…", () => {
  it.each([
    [true, 1],
    [false, 0]
  ])(
    "leaves the page of the folder before only once one was picked (%s)",
    async (picked, calls) => {
      const showSurface = vi.fn();
      const leave = vi.fn();
      await folderIntoCode(() => Promise.resolve(picked), { showSurface }, leave)?.();
      expect(leave).toHaveBeenCalledTimes(calls);
      expect(showSurface).toHaveBeenCalledTimes(calls);
    }
  );
});
