import { describe, expect, it } from "vitest";

import { LiveTurnTracker } from "./live-turn-tracker.js";
import { finalizeTurnPresentation } from "./build-turn-collapse-summary.js";

describe("LiveTurnTracker.progressTool", () => {
  function runningTracker(): LiveTurnTracker {
    const tracker = new LiveTurnTracker();
    tracker.upsertTool({ toolCallId: "c1", toolName: "deep_research", args: { topic: "toucans" } });
    return tracker;
  }

  const page = (name: string) => ({ url: `https://www.${name}.test/a`, title: name });
  const listed = (tracker: LiveTurnTracker) =>
    tracker.getPresentation()!.steps[0]!.detail?.list?.records ?? [];

  it("sets the live activity line and lists the pages read, each once", () => {
    const tracker = runningTracker();
    expect(tracker.progressTool("c1", { activity: "Round 1 · searching “toucans”" })).toBe(true);
    expect(tracker.progressTool("c1", { pages: [page("a")] })).toBe(true);
    expect(tracker.progressTool("c1", { pages: [page("a"), page("b"), page("b")] })).toBe(true);
    const step = tracker.getPresentation()!.steps[0]!;
    expect(step.activity).toBe("Round 1 · searching “toucans”");
    expect(listed(tracker)).toEqual([
      { title: "a", url: "https://www.a.test/a", site: "a.test" },
      { title: "b", url: "https://www.b.test/a", site: "b.test" }
    ]);
  });

  it("ignores unknown calls, empty updates and finished steps", () => {
    const tracker = runningTracker();
    expect(tracker.progressTool("nope", { activity: "x" })).toBe(false);
    expect(tracker.progressTool("c1", { activity: "  ", pages: [] })).toBe(false);
    tracker.completeTool("c1");
    expect(tracker.progressTool("c1", { activity: "late" })).toBe(false);
  });

  it("does not reopen a settled step on a late argument chunk", () => {
    const tracker = runningTracker();
    tracker.cancelInFlightTools("stopped");
    tracker.upsertTool({ toolCallId: "c1", toolName: "deep_research", streamedArgsChars: 4_000 });
    expect(tracker.getPresentation()!.steps[0]!.phase).toBe("cancelled");
  });

  it("caps the live list and drops it when the step settles", () => {
    const tracker = runningTracker();
    for (let i = 0; i < 50; i++) tracker.progressTool("c1", { pages: [page(`p${i}`)] });
    expect(listed(tracker)).toHaveLength(12);
    tracker.completeTool("c1");
    expect(tracker.getPresentation()!.steps[0]!.detail).toBeUndefined();
  });

  it("keeps the last lines a running tool printed, without terminal escapes", () => {
    const tracker = runningTracker();
    const printed = Array.from({ length: 30 }, (_, i) => `line ${i}`).join("\n");
    expect(
      tracker.progressTool("c1", { output: `${printed}\n\u001b[32mall green\u001b[0m\n` })
    ).toBe(true);
    const lines = tracker.getPresentation()!.steps[0]!.liveOutput!.split("\n");
    expect(lines).toHaveLength(12);
    expect(lines[0]).toBe("line 19");
    expect(lines.at(-1)).toBe("all green");
  });

  it("reports no change for the same output and drops it when the step settles", () => {
    const tracker = runningTracker();
    expect(tracker.progressTool("c1", { output: "compiling\n" })).toBe(true);
    expect(tracker.progressTool("c1", { output: "compiling\n" })).toBe(false);
    expect(tracker.progressTool("c1", { output: "" })).toBe(true);
    expect(tracker.getPresentation()!.steps[0]!.liveOutput).toBe("");
    tracker.progressTool("c1", { output: "linking\n" });
    tracker.completeTool("c1");
    expect(tracker.getPresentation()!.steps[0]!.liveOutput).toBeUndefined();

    const persisted = runningTracker();
    persisted.progressTool("c1", { output: "half way\n" });
    expect(finalizeTurnPresentation(persisted.getPresentation()!).steps[0]!.liveOutput).toBe(
      undefined
    );
  });

  it("cuts one very long line from the front on a character boundary", () => {
    const tracker = runningTracker();
    tracker.progressTool("c1", { output: `${"😀".repeat(2_000)}done` });
    const live = tracker.getPresentation()!.steps[0]!.liveOutput!;
    expect(live.endsWith("😀done")).toBe(true);
    expect(live.length).toBeLessThanOrEqual(1_202);
    expect(live.startsWith("😀")).toBe(true);
  });

  it("drops the activity line when the step completes, fails, is cancelled or persisted", () => {
    const completed = runningTracker();
    completed.progressTool("c1", { activity: "working" });
    completed.completeTool("c1");
    expect(completed.getPresentation()!.steps[0]!.activity).toBeUndefined();

    const failed = runningTracker();
    failed.progressTool("c1", { activity: "working" });
    failed.failInFlightTools("stream dropped");
    expect(failed.getPresentation()!.steps[0]!.activity).toBeUndefined();

    const cancelled = runningTracker();
    cancelled.progressTool("c1", { activity: "working" });
    cancelled.cancelInFlightTools("stopped");
    expect(cancelled.getPresentation()!.steps[0]!.activity).toBeUndefined();

    const persisted = runningTracker();
    persisted.progressTool("c1", { activity: "working" });
    const finished = finalizeTurnPresentation(persisted.getPresentation()!);
    expect(finished.steps[0]!.activity).toBeUndefined();
  });
});

describe("LiveTurnTracker argument stream", () => {
  it("shows the size while a large call's arguments stream and drops it when the tool starts", () => {
    const tracker = new LiveTurnTracker();
    tracker.upsertTool({ toolCallId: "c1", toolName: "create_document", streamedArgsChars: 900 });
    expect(tracker.getPresentation()!.steps[0]!.activity).toBeUndefined();
    tracker.upsertTool({
      toolCallId: "c1",
      toolName: "create_document",
      streamedArgsChars: 18_600
    });
    expect(tracker.getPresentation()!.steps[0]!.activity).toBe("Writing · 18 KB");

    expect(tracker.endArgumentStream("c1")).toBe(true);
    expect(tracker.getPresentation()!.steps[0]!.activity).toBeUndefined();
    expect(tracker.endArgumentStream("c1")).toBe(false);
  });

  it("never clears a progress line the tool itself reported", () => {
    const tracker = new LiveTurnTracker();
    tracker.upsertTool({ toolCallId: "c1", toolName: "deep_research", streamedArgsChars: 4_096 });
    tracker.progressTool("c1", { activity: "Round 1 · searching" });
    expect(tracker.endArgumentStream("c1")).toBe(false);
    expect(tracker.getPresentation()!.steps[0]!.activity).toBe("Round 1 · searching");
  });
});

describe("LiveTurnTracker.completeTool", () => {
  it("drops the running label when the finished step has no summary of its own", () => {
    const tracker = new LiveTurnTracker();
    tracker.upsertTool({ toolCallId: "ls1", toolName: "workspace_ls", args: { path: "." } });
    expect(tracker.getPresentation()!.steps[0]!.summary).toBe("Listing .");
    tracker.completeTool("ls1", "completed", undefined, { title: "Listed", summary: "" });
    const step = tracker.getPresentation()!.steps[0]!;
    expect(step.title).toBe("Listed");
    expect(step.summary).toBe("");
  });

  it("keeps the running summary when the completion carries no presentation", () => {
    const tracker = new LiveTurnTracker();
    tracker.upsertTool({ toolCallId: "ls2", toolName: "workspace_ls", args: { path: "." } });
    tracker.completeTool("ls2");
    expect(tracker.getPresentation()!.steps[0]!.summary).toBe("Listing .");
  });
});
