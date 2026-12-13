import { describe, expect, it } from "vitest";

import { buildToolPresentation } from "./build-tool-presentation.js";
import { LiveTurnTracker } from "./live-turn-tracker.js";

const scan = JSON.stringify({ error_count: 2, warning_count: 1, findings: [] });

describe("step outcome", () => {
  it("is set when the result arrives and never while the step runs", () => {
    const running = buildToolPresentation({ toolName: "workspace_quality_scan", phase: "running" });
    expect(running.outcome).toBeUndefined();
    expect(running.phrases?.outcome).toBeUndefined();
    const done = buildToolPresentation({
      toolName: "workspace_quality_scan",
      phase: "completed",
      rawOutput: scan
    });
    expect(done.outcome).toBe("2 errors · 1 warning");
    expect(done.phrases?.outcome).toEqual([
      { key: "outcome.errors", args: { count: 2 } },
      { key: "outcome.warnings", args: { count: 1 } }
    ]);
  });

  it("names a failed shell step's exit code and leaves a successful one without", () => {
    const failed = buildToolPresentation({
      toolName: "shell_exec",
      args: { command: "pytest -q" },
      phase: "failed",
      isError: true,
      rawOutput: JSON.stringify({ exit_code: 1, output: "1 failed" })
    });
    expect(failed.outcome).toBe("exit 1");
    const ok = buildToolPresentation({
      toolName: "shell_exec",
      args: { command: "pytest -q" },
      phase: "completed",
      rawOutput: "3 passed"
    });
    expect(ok.outcome).toBeUndefined();
  });

  it("rides the live step from the completion and survives a restore round trip", () => {
    const tracker = new LiveTurnTracker();
    tracker.upsertTool({ toolCallId: "c1", toolName: "workspace_quality_scan", args: {} });
    expect(tracker.getPresentation()!.steps[0]!.outcome).toBeUndefined();
    const done = buildToolPresentation({
      toolName: "workspace_quality_scan",
      phase: "completed",
      rawOutput: scan
    });
    tracker.completeTool("c1", "completed", undefined, {
      title: done.title,
      summary: done.summary,
      ...(done.phrases ? { phrases: done.phrases } : {}),
      ...(done.outcome ? { outcome: done.outcome } : {})
    });
    const step = tracker.getPresentation()!.steps[0]!;
    expect(step.outcome).toBe("2 errors · 1 warning");
    expect(step.phrases?.outcome).toEqual(done.phrases?.outcome);
  });
});

describe("step program", () => {
  it("is the command's argv0 brief of a shell exec or start, described or not, running or done", () => {
    for (const phase of ["running", "completed"] as const) {
      const plain = buildToolPresentation({
        toolName: "shell_exec",
        args: { command: "cd web && npx vitest run" },
        phase
      });
      expect(plain.program).toBe("vitest");
      const described = buildToolPresentation({
        toolName: "shell_exec",
        args: { command: "ioreg -l", description: "Read the battery state" },
        phase
      });
      expect(described.program).toBe("ioreg");
    }
    expect(
      buildToolPresentation({
        toolName: "shell_start",
        args: { command: "npm run dev" },
        phase: "running"
      }).program
    ).toBe("npm");
  });

  it("is absent where no program is named", () => {
    expect(
      buildToolPresentation({ toolName: "shell_exec", args: {}, phase: "running" }).program
    ).toBeUndefined();
    expect(
      buildToolPresentation({
        toolName: "workspace_read",
        args: { path: "a.ts" },
        phase: "running"
      }).program
    ).toBeUndefined();
  });

  it("rides the live step while it runs and after it settles", () => {
    const tracker = new LiveTurnTracker();
    tracker.upsertTool({
      toolCallId: "c1",
      toolName: "shell_exec",
      args: { command: "npm test" }
    });
    expect(tracker.getPresentation()!.steps[0]).toMatchObject({
      program: "npm",
      command: "npm test"
    });
    tracker.completeTool("c1", "completed", undefined, { title: "Ran a command", summary: "" });
    expect(tracker.getPresentation()!.steps[0]!.program).toBe("npm");
  });

  it("leaves the collapsed text without the brief", () => {
    const done = buildToolPresentation({
      toolName: "shell_exec",
      args: { command: "npm test", working_directory: "web" },
      phase: "completed",
      rawOutput: "ok"
    });
    expect(done).toMatchObject({ program: "npm", subtitle: "web", summary: "" });
  });
});

describe("step outcome of real cards", () => {
  const outcomeOf = (toolName: string, output: string, failed = false) =>
    buildToolPresentation({
      toolName,
      phase: failed ? "failed" : "completed",
      isError: failed,
      rawOutput: output
    }).outcome;

  it("counts the commits of a git log and the matches of a search", () => {
    const log = JSON.stringify({
      success: true,
      entries: [{ message: "water beds" }, { message: "mulch" }, { message: "prune" }]
    });
    expect(outcomeOf("git", log)).toBe("3 entries");
    expect(outcomeOf("workspace_search", "src/a.ts:3:needle\nsrc/b.ts:9:needle")).toBe("2 matches");
  });

  it("counts a plain glob listing by line and says nothing for an empty one", () => {
    expect(outcomeOf("workspace_glob", "a.md\nb.md\nc.md")).toBe("3 entries");
    expect(outcomeOf("workspace_glob", "")).toBeUndefined();
  });

  it("says how many checks of a failed verify run passed", () => {
    const run = JSON.stringify({
      summary: "1 of 2 checks failed",
      checks: [
        { check: "build", success: true },
        { check: "test", success: false, output: "1 failed" }
      ]
    });
    expect(outcomeOf("workspace_verify_project", run, true)).toBe("1 of 2 passed");
  });
});
