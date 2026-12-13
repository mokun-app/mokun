import { describe, expect, it } from "vitest";

import { runSerialized } from "./keyed-serial.js";

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

describe("runSerialized", () => {
  it("runs tasks of one key in call order without overlap, others concurrently", async () => {
    const log: string[] = [];
    const task = (name: string, ms: number) => async () => {
      log.push(`${name}:start`);
      await pause(ms);
      log.push(`${name}:end`);
    };
    await Promise.all([
      runSerialized("a", task("a1", 20)),
      runSerialized("a", task("a2", 1)),
      runSerialized("b", task("b1", 5))
    ]);
    expect(log.indexOf("a1:end")).toBeLessThan(log.indexOf("a2:start"));
    expect(log.indexOf("b1:start")).toBeLessThan(log.indexOf("a1:end"));
  });

  it("keeps going after a failed task and still answers that task's error", async () => {
    const failing = runSerialized("k", async () => {
      throw new Error("boom");
    });
    const next = runSerialized("k", async () => "ok");
    await expect(failing).rejects.toThrow("boom");
    await expect(next).resolves.toBe("ok");
  });
});
