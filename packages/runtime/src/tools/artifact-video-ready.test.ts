import vm from "node:vm";

import { describe, expect, it } from "vitest";

import { settleMotionReady } from "./artifact-video-capture.js";

/** A page whose script context answers what the capture's readiness script evaluates. */
function pageRunning(window: Record<string, unknown>): {
  evaluate(script: string): Promise<unknown>;
} {
  return { evaluate: async (script) => vm.runInNewContext(script, { window }) };
}

describe("settleMotionReady", () => {
  it("is true at once for a page without the motion kit", async () => {
    await expect(settleMotionReady(pageRunning({}))).resolves.toBe(true);
  });

  it("waits for the promises the page handed to MokunMotion.ready", async () => {
    let release = (): void => undefined;
    const pending = new Promise<void>((resolve) => (release = resolve));
    const page = pageRunning({ __mokunMotion: { whenReady: () => pending } });

    let settled = false;
    const waiting = settleMotionReady(page, 5_000).then((ok) => {
      settled = true;
      return ok;
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(settled).toBe(false);

    release();
    await expect(waiting).resolves.toBe(true);
  });

  it("films past a promise that never settles, within the bound", async () => {
    const page = pageRunning({ __mokunMotion: { whenReady: () => new Promise(() => undefined) } });
    const started = Date.now();
    await expect(settleMotionReady(page, 30)).resolves.toBe(false);
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it("fails open when the page cannot answer", async () => {
    const broken = { evaluate: async () => Promise.reject(new Error("page closed")) };
    await expect(settleMotionReady(broken, 1_000)).resolves.toBe(false);
  });
});
