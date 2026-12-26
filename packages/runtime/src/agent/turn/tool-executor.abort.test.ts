import { describe, expect, it, vi } from "vitest";

import { runToolWithOptionalAbort } from "./tool-executor.js";

describe("runToolWithOptionalAbort", () => {
  it("returns cancelled when the signal is already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    const run = vi.fn(async () => "ok");
    const result = await runToolWithOptionalAbort(controller.signal, run);
    expect(JSON.parse(result)).toMatchObject({ code: "aborted" });
    expect(run).not.toHaveBeenCalled();
  });

  it("resolves cancelled when abort fires mid-flight", async () => {
    const controller = new AbortController();
    const resultPromise = runToolWithOptionalAbort(
      controller.signal,
      () =>
        new Promise<string>((resolve) => {
          setTimeout(() => resolve("late"), 500);
        })
    );
    controller.abort();
    const result = await resultPromise;
    expect(JSON.parse(result)).toMatchObject({ code: "aborted", success: false });
  });

  it("returns the tool result when not aborted", async () => {
    const result = await runToolWithOptionalAbort(undefined, async () => "done");
    expect(result).toBe("done");
  });
});
