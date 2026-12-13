import { describe, expect, it } from "vitest";

import { IdlePromptForkGate } from "./idle-prompt-fork.js";

describe("IdlePromptForkGate", () => {
  it("runs exclusive work and returns the result", async () => {
    const gate = new IdlePromptForkGate();
    const result = await gate.runExclusive(async () => 42);
    expect(result).toBe(42);
  });

  it("aborts in-flight work when abortInFlight is called", async () => {
    const gate = new IdlePromptForkGate();
    let sawAbort = false;

    const pending = gate.runExclusive(async (signal) => {
      await new Promise<void>((resolve) => {
        signal.addEventListener("abort", () => {
          sawAbort = true;
          resolve();
        });
      });
      return "done";
    });

    gate.abortInFlight();
    await expect(pending).resolves.toBeUndefined();
    expect(sawAbort).toBe(true);
  });

  it("serializes overlapping runExclusive calls", async () => {
    const gate = new IdlePromptForkGate();
    const order: string[] = [];

    const first = gate.runExclusive(async (signal) => {
      order.push("first-start");
      await new Promise((r) => setTimeout(r, 20));
      order.push(signal.aborted ? "first-aborted" : "first-end");
      return 1;
    });

    await Promise.resolve();
    const second = gate.runExclusive(async () => {
      order.push("second");
      return 2;
    });

    expect(await first).toBeUndefined();
    expect(await second).toBe(2);
    expect(order).toContain("first-start");
    expect(order).toContain("first-aborted");
    expect(order).toContain("second");
  });

  it("does not throw when the aborted run rejects with abort", async () => {
    const gate = new IdlePromptForkGate();
    const pending = gate.runExclusive(async (signal) => {
      await new Promise<void>((_resolve, reject) => {
        signal.addEventListener("abort", () => {
          reject(new Error("aborted"));
        });
      });
      return "never";
    });
    gate.abortInFlight();
    await expect(pending).resolves.toBeUndefined();
  });
});
