import { PassThrough } from "node:stream";

import { describe, expect, it } from "vitest";

import { drainStream, execExitCode, resolveExecSessionId } from "./headless-exec.js";

describe("mokun exec exit code", () => {
  it("maps the run's terminal phase to an exit code", () => {
    expect(execExitCode("completed")).toBe(0);
    expect(execExitCode("blocked")).toBe(1);
    expect(execExitCode("cancelled")).toBe(1);
    expect(execExitCode("failed")).toBe(2);
    expect(execExitCode(undefined)).toBe(2);
  });
});

describe("mokun exec sessions", () => {
  const deps = (known: string[]) => ({
    latestSessionId: () => known[0],
    sessionExists: (id: string) => known.includes(id)
  });

  it("fails an unknown --resume id instead of starting a new chat", () => {
    expect(resolveExecSessionId({ resume: "nope", continueLast: false }, deps(["a"]))).toEqual({
      error: '--resume: no session "nope"'
    });
    expect(resolveExecSessionId({ resume: "a", continueLast: false }, deps(["a"]))).toEqual({
      sessionId: "a"
    });
  });

  it("continues the latest session, or fails when there is none", () => {
    expect(resolveExecSessionId({ continueLast: true }, deps(["b", "a"]))).toEqual({
      sessionId: "b"
    });
    expect(resolveExecSessionId({ continueLast: true }, deps([]))).toMatchObject({
      error: expect.stringContaining("--continue")
    });
    expect(resolveExecSessionId({ continueLast: false }, deps(["a"]))).toEqual({});
  });
});

describe("mokun exec stdout drain", () => {
  it("resolves only after earlier writes were consumed", async () => {
    const stream = new PassThrough({ highWaterMark: 4 });
    const big = "x".repeat(64 * 1024);
    stream.write(big);
    let drained = false;
    const pending = drainStream(stream as unknown as NodeJS.WriteStream).then(() => {
      drained = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(drained).toBe(false);
    let read = "";
    stream.on("data", (chunk: Buffer) => {
      read += chunk.toString();
    });
    await pending;
    expect(read.length).toBe(big.length);
  });
});
