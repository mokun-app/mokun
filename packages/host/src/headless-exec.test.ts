import { PassThrough } from "node:stream";

import { mkdirSync } from "node:fs";

import { makeTempDirSync } from "@mokun/core/test-support";
import { defaultSettings, getSessionsDir, loadSession, saveSession } from "@mokun/runtime";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  drainStream,
  execExitCode,
  markStartedChat,
  resolveExecSessionId
} from "./headless-exec.js";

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

describe("mokun exec chat mark", () => {
  afterEach(() => void vi.unstubAllEnvs());

  function run(id: string) {
    vi.stubEnv("HOME", makeTempDirSync("mokun-exec-mark-"));
    mkdirSync(getSessionsDir(), { recursive: true });
    let messages: Array<{ role: string; text: string; createdAt: number }> = [];
    let listener = () => {};
    const store = {
      getState: () => ({ messages }),
      subscribe: (next: () => void) => {
        listener = next;
        return () => void (listener = () => {});
      }
    };
    const save = vi.fn(() => saveSession(id, { messages }, defaultSettings, "/tmp/exec-mark"));
    const finish = markStartedChat({ sessionId: id, store } as never, save);
    const prompt = () => {
      messages = [{ role: "user", text: "list the piers", createdAt: 1 }];
      listener();
      listener();
    };
    return { save, finish, prompt };
  }

  it("marks the chat as soon as it holds the prompt, saving it once", () => {
    const { save, prompt } = run("exec-a");
    expect(save).not.toHaveBeenCalled();
    prompt();
    expect(save).toHaveBeenCalledTimes(1);
    expect(loadSession("exec-a")?.headless).toBe(true);
  });

  it("marks a chat that only the shutdown stored, and stores none itself", () => {
    const { save, finish } = run("exec-b");
    finish();
    expect(loadSession("exec-b")).toBeNull();
    const notice = { role: "assistant", text: "blocked", createdAt: 1 };
    saveSession("exec-b", { messages: [notice] }, defaultSettings, "/tmp/exec-mark");
    finish();
    expect(save).not.toHaveBeenCalled();
    expect(loadSession("exec-b")?.headless).toBe(true);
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
