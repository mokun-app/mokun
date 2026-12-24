import { readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import { ReplayTraceRecorder } from "./trace-recorder.js";
import { loadReplayTrace } from "../../replay/trace-loader.js";
import { makeTempDir } from "@mokun/core/test-support";

describe("ReplayTraceRecorder", () => {
  it("serializes concurrent records, redacts before writing, and uses private permissions", async () => {
    const dir = await makeTempDir("trace-test-");
    const file = path.join(dir, "nested", "trace.jsonl");
    const recorder = new ReplayTraceRecorder(file, { traceId: "trace-1" });
    for (let index = 0; index < 20; index++) {
      recorder.record({ type: "provider_error", error: `Bearer secret-token-${index}` });
    }
    await recorder.flush();
    const text = await readFile(file, "utf8");
    expect(text).not.toContain("secret-token");
    const events = await loadReplayTrace(file);
    expect(events).toHaveLength(21);
    expect(events.slice(1).map((event) => "sequence" in event && event.sequence)).toEqual(
      Array.from({ length: 20 }, (_, index) => index + 1)
    );
    expect((await stat(file)).mode & 0o777).toBe(0o600);
  });

  it("keeps the model's own call on a tool_call the harness rewrote", async () => {
    const dir = await makeTempDir("trace-rewrite-");
    const file = path.join(dir, "trace.jsonl");
    const recorder = new ReplayTraceRecorder(file, { traceId: "trace-r" });
    recorder.noteModelToolCall("c1", { name: "shell_task", arguments: '{"action":"read"}' });
    // A second rewrite pass sees the already rewritten call: the first note wins.
    recorder.noteModelToolCall("c1", { name: "shell_task", arguments: '{"action":"task"}' });
    recorder.noteModelToolCall("c2", { name: "Bash", arguments: '{"command":"ls"}' });
    recorder.noteModelToolCall("dropped", { name: "Bash", arguments: "{}" });
    const call = (callId: string, toolName: string, rawArguments: string) =>
      recorder.record({ type: "tool_call", callId, toolName, rawArguments, mode: "pure" });
    call("c1", "shell_task", '{"action":"task"}');
    call("c2", "shell_exec", '{"command":"ls"}');
    call("c3", "workspace_read", '{"path":"a.ts"}');
    call("c1", "shell_task", '{"action":"task"}');
    recorder.record({ type: "run_finish", outcome: "completed" });
    call("dropped", "shell_exec", "{}");
    await recorder.flush();

    const calls = (await loadReplayTrace(file)).filter((event) => event.type === "tool_call");
    expect(calls[0]).toMatchObject({ rawArguments: '{"action":"task"}' });
    expect(calls[0]).toMatchObject({ modelArguments: '{"action":"read"}' });
    expect(calls[0]).not.toHaveProperty("rewrittenFrom");
    expect(calls[1]).toMatchObject({ toolName: "shell_exec", rewrittenFrom: "Bash" });
    expect(calls[1]).not.toHaveProperty("modelArguments");
    // Unrewritten calls, a consumed note and a note cleared by run_finish add nothing.
    for (const event of calls.slice(2)) {
      expect(event).not.toHaveProperty("rewrittenFrom");
      expect(event).not.toHaveProperty("modelArguments");
    }
  });

  it("drops a failed write without rejecting or stalling later writes", async () => {
    const dir = await makeTempDir("trace-fail-");
    // A file where the trace directory should be: mkdir fails until it is gone.
    const blocker = path.join(dir, "nested");
    await writeFile(blocker, "not a directory", "utf8");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const recorder = new ReplayTraceRecorder(path.join(blocker, "trace.jsonl"), {
        traceId: "trace-f"
      });
      recorder.record({ type: "provider_error", error: "lost" });
      await expect(recorder.flush()).resolves.toBeUndefined();
      expect(warn).toHaveBeenCalledTimes(1);

      await rm(blocker);
      recorder.record({ type: "provider_error", error: "kept" });
      await recorder.flush();
      const lines = (await readFile(path.join(blocker, "trace.jsonl"), "utf8")).trim().split("\n");
      expect(lines.map((line) => JSON.parse(line))).toEqual([
        expect.objectContaining({ type: "provider_error", sequence: 2, error: "kept" })
      ]);
    } finally {
      warn.mockRestore();
    }
  });

  it("scopes submit events to the run in flight and retains the session only on request", async () => {
    const dir = await makeTempDir("trace-scope-");
    const lean = new ReplayTraceRecorder(path.join(dir, "lean.jsonl"), { traceId: "t-lean" });
    const kept = new ReplayTraceRecorder(path.join(dir, "kept.jsonl"), {
      traceId: "t-kept",
      retainSession: true
    });
    for (const recorder of [lean, kept]) {
      recorder.record({ type: "provider_error", error: "first submit" });
      expect(recorder.getSubmitEvents()).toHaveLength(1);
      recorder.record({ type: "run_finish", outcome: "completed" });
      expect(recorder.getSubmitEvents()).toHaveLength(0);
      recorder.record({ type: "provider_error", error: "second submit" });
      expect(recorder.getSubmitEvents().map((event) => event.type)).toEqual(["provider_error"]);
    }
    expect(lean.getSessionEvents()).toHaveLength(0);
    expect(kept.getSessionEvents().map((event) => event.type)).toEqual([
      "provider_error",
      "run_finish",
      "provider_error"
    ]);
    await Promise.all([lean.flush(), kept.flush()]);
  });

  it("batches same-tick records into ordered appends, mirrors included", async () => {
    const dir = await makeTempDir("trace-batch-");
    const file = path.join(dir, "trace.jsonl");
    const mirrorFile = path.join(dir, "mirror", "trace.jsonl");
    const recorder = new ReplayTraceRecorder(file, { traceId: "t-batch" });
    recorder.mirrorTo(new ReplayTraceRecorder(mirrorFile, { traceId: "t-batch" }));
    for (let index = 0; index < 50; index++) {
      recorder.record({ type: "provider_error", error: `e${index}` });
      if (index === 24) await recorder.flush();
    }
    await recorder.flush();
    for (const target of [file, mirrorFile]) {
      const events = await loadReplayTrace(target);
      expect(events).toHaveLength(51);
      expect(
        events.slice(1).map((event) => "error" in event && (event as { error: string }).error)
      ).toEqual(Array.from({ length: 50 }, (_, index) => `e${index}`));
    }
  });

  it("recreates a trace directory that was removed mid-session", async () => {
    const dir = await makeTempDir("trace-removed-");
    const nested = path.join(dir, "nested");
    const file = path.join(nested, "trace.jsonl");
    const recorder = new ReplayTraceRecorder(file, { traceId: "t-removed" });
    recorder.record({ type: "provider_error", error: "before" });
    await recorder.flush();
    await rm(nested, { recursive: true });
    recorder.record({ type: "provider_error", error: "after" });
    await recorder.flush();
    const lines = (await readFile(file, "utf8")).trim().split("\n");
    expect(lines.map((line) => JSON.parse(line))).toEqual([
      expect.objectContaining({ type: "provider_error", error: "after" })
    ]);
  });

  it("skips foreign session JSONL lines that share the sidecar (usage ledger)", async () => {
    const dir = await makeTempDir("trace-mixed-");
    const file = path.join(dir, "trace.jsonl");
    const header = { type: "trace_header", version: 1, traceId: "x", createdAt: "now" };
    const usage = {
      kind: "usage",
      sessionId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
      submitId: "sub-1",
      turn: 1,
      at: 1,
      promptTokens: 8
    };
    const errorEvent = {
      type: "provider_error",
      sequence: 1,
      recordedAt: "now",
      error: "boom"
    };
    await writeFile(
      file,
      [usage, header, usage, errorEvent].map((event) => JSON.stringify(event)).join("\n") + "\n",
      "utf8"
    );
    const events = await loadReplayTrace(file);
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject(header);
    expect(events[1]).toMatchObject({ type: "provider_error", sequence: 1 });
  });

  it("loads a valid prefix when a crash leaves one partial trailing line", async () => {
    const dir = await makeTempDir("trace-partial-");
    const file = path.join(dir, "trace.jsonl");
    await writeFile(
      file,
      `${JSON.stringify({ type: "trace_header", version: 1, traceId: "x", createdAt: "now" })}\n{"type":`,
      "utf8"
    );
    expect(await loadReplayTrace(file)).toHaveLength(1);
  });
});
