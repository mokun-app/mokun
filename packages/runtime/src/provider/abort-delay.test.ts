import { describe, expect, it } from "vitest";

import { delayMs } from "./abort-delay.js";

describe("delayMs", () => {
  it("resolves after the delay when not aborted", async () => {
    const started = Date.now();
    await delayMs(25);
    expect(Date.now() - started).toBeGreaterThanOrEqual(20);
  });

  it("rejects promptly when the signal is already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(delayMs(5_000, controller.signal)).rejects.toMatchObject({
      name: "AbortError"
    });
  });

  it("rejects during backoff when cancellation fires", async () => {
    const controller = new AbortController();
    const pending = delayMs(5_000, controller.signal);
    setTimeout(() => controller.abort(), 20);
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });
});
