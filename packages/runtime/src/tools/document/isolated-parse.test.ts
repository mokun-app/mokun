import { describe, expect, it } from "vitest";

import { ParseIsolationError, runIsolatedParse } from "./isolated-parse.js";

const worker = (body: string) =>
  `const { parentPort, workerData } = require("node:worker_threads");\n${body}`;

describe("runIsolatedParse", () => {
  it("resolves with the value the parser posts", async () => {
    await expect(
      runIsolatedParse(
        worker("parentPort.postMessage({ ok: true, value: workerData.n * 2 });"),
        { n: 21 },
        5_000
      )
    ).resolves.toBe(42);
  });

  it("reports a parser that gives up on its input as a rejected isolation error", async () => {
    const failure = await runIsolatedParse(
      worker('parentPort.postMessage({ ok: false, error: "Cyclic chain in the input" });'),
      {},
      5_000
    ).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(ParseIsolationError);
    expect(failure).toMatchObject({ reason: "rejected", message: "Cyclic chain in the input" });
  });

  it("kills a parser that never returns at the deadline", async () => {
    const failure = await runIsolatedParse(worker("for (;;) {}"), {}, 200).catch(
      (error: unknown) => error
    );
    expect(failure).toMatchObject({ name: "ParseIsolationError", reason: "deadline" });
  });
});
