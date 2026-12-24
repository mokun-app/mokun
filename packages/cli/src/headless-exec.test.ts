import { PassThrough } from "node:stream";

import type { StoreMessage } from "@mokun/runtime";
import { describe, expect, it } from "vitest";

import {
  drainStream,
  execExitCode,
  parseExecArgs,
  resolveExecSessionId,
  settledMessageLines,
  splitRuleList
} from "./headless-exec.js";

function msg(
  id: string,
  role: StoreMessage["role"],
  text: string,
  phase?: "running" | "completed"
): StoreMessage {
  return {
    id,
    order: 0,
    role,
    text,
    createdAt: 0,
    ...(phase
      ? {
          toolName: "shell_exec",
          toolCallId: `call-${id}`,
          presentation: { kind: "tool", phase, title: "", summary: "", icon: "terminal" }
        }
      : {})
  } as StoreMessage;
}

describe("mokun exec arguments", () => {
  it("reads the prompt, format, session and permission flags", () => {
    const parsed = parseExecArgs([
      "--output-format",
      "stream-json",
      "--permission-mode",
      "full-auto",
      "--allowed-tools",
      "Bash(npm test:*),Read",
      "--disallowed-tools",
      "Bash(git push:*)",
      "--resume",
      "abc",
      "fix",
      "the",
      "build"
    ]);
    expect(parsed).toMatchObject({
      prompt: "fix the build",
      outputFormat: "stream-json",
      permissionMode: "full-auto",
      allowedTools: ["Bash(npm test:*)", "Read"],
      disallowedTools: ["Bash(git push:*)"],
      resume: "abc",
      continueLast: false,
      dangerouslySkipSandbox: false
    });
  });

  it("refuses what it cannot run", () => {
    expect(parseExecArgs([])).toEqual({ error: "a prompt is required" });
    expect(parseExecArgs(["--output-format", "xml", "x"])).toMatchObject({
      error: expect.stringContaining("output-format")
    });
    expect(parseExecArgs(["--permission-mode", "yolo", "x"])).toMatchObject({
      error: expect.stringContaining("permission-mode")
    });
    expect(parseExecArgs(["--resume", "a", "--continue", "x"])).toMatchObject({
      error: expect.stringContaining("not both")
    });
    expect(parseExecArgs(["--frobnicate", "x"])).toEqual({ error: "unknown option --frobnicate" });
  });

  it("keeps commas and spaces inside a rule's parentheses", () => {
    expect(splitRuleList("Bash(npm run test, lint:*) Read,  Edit(src/**)")).toEqual([
      "Bash(npm run test, lint:*)",
      "Read",
      "Edit(src/**)"
    ]);
  });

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

describe("mokun exec stream-json", () => {
  it("holds a parallel tool placeholder until its result is attached", () => {
    const emitted = new Map<string, string>();
    // Two parallel calls: t1 is no longer last, but still running.
    const live = [
      msg("a", "assistant", "running both"),
      msg("t1", "tool", "…", "running"),
      msg("t2", "tool", "…", "running")
    ];
    expect(
      settledMessageLines(live, emitted, false).map((line) => (line as { id: string }).id)
    ).toEqual(["a"]);
    const done = [
      live[0]!,
      msg("t1", "tool", "ok 1", "completed"),
      msg("t2", "tool", "ok 2", "completed")
    ];
    expect(settledMessageLines(done, emitted, false)).toEqual([
      expect.objectContaining({ id: "t1", text: "ok 1", tool_call_id: "call-t1" }),
      expect.objectContaining({ id: "t2", text: "ok 2" })
    ]);
    expect(settledMessageLines(done, emitted, true)).toEqual([]);
  });

  it("writes the last message at run end and re-emits a changed message by id", () => {
    const emitted = new Map<string, string>();
    const first = [msg("u", "user", "hi"), msg("a", "assistant", "partial")];
    expect(settledMessageLines(first, emitted, false)).toHaveLength(1);
    expect(settledMessageLines(first, emitted, true)).toEqual([
      expect.objectContaining({ id: "a", text: "partial" })
    ]);
    const edited = [first[0]!, msg("a", "assistant", "final answer")];
    expect(settledMessageLines(edited, emitted, true)).toEqual([
      expect.objectContaining({ id: "a", text: "final answer", update: true })
    ]);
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
