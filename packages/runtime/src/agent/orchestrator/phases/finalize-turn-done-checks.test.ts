import { afterEach, describe, expect, it, vi } from "vitest";

import { EvidenceLedger } from "../../evidence/evidence-ledger.js";
import { RunSteeringState } from "../loop-turn/loop-turn-steering-state.js";
import { RunOutputState } from "../loop-turn/loop-turn-output-state.js";
import { SubmitInputState } from "../host-submit-input-state.js";
import { RECOVERY_BUDGETS } from "../../turn/run/recovery-budgets.js";

function submitInputOf(traceSubmitId: string): SubmitInputState {
  const submitInput = new SubmitInputState();
  submitInput.beginTrace(traceSubmitId, undefined);
  return submitInput;
}

const runUserCommand = vi.fn();
/** The containment the mocked runner reports, as a sandboxed harness run does. */
let runContainment: unknown;
let suiteScope: "affected" | "full" = "affected";
let testLabel = "vitest-related";
vi.mock("../../../sandbox/run-user-command.js", () => ({
  runUserCommand: (...args: unknown[]) => runUserCommand(...args),
  runUserCommandDetailed: async (...args: unknown[]) => ({
    result: await runUserCommand(...args),
    timedOut: false,
    ...(runContainment ? { containment: runContainment } : {})
  }),
  runWithUserCommandAbort: (_signal: unknown, fn: () => unknown) => fn()
}));
const workspaceRunnablePreflight = vi.fn();
let manifest: string | null = null;
vi.mock("../../../tools/runnable-preflight.js", () => ({
  detectWorkspaceManifest: () => manifest,
  workspaceRunnablePreflight: (...args: unknown[]) => workspaceRunnablePreflight(...args)
}));
vi.mock("../../../tools/project-test-affected.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../tools/project-test-affected.js")>()),
  resolveAffectedTestCommand: async (_root: string, changed: string[]) =>
    changed.some((p) => p.endsWith(".ts"))
      ? {
          command: "vitest",
          args: ["related", "--run"],
          label: testLabel,
          scope: suiteScope
        }
      : { skipped: true, skipReason: "no testable source changed" }
}));
const setStructuredRunControl = vi.fn();
vi.mock("../run-controls.js", () => ({
  setStructuredRunControl: (...args: unknown[]) => setStructuredRunControl(...args)
}));
const stopWithAnswer = vi.fn(() => ({ stopped: true }));
vi.mock("./complete-turn.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./complete-turn.js")>()),
  stopWithAnswer: (...args: unknown[]) => stopWithAnswer(...(args as []))
}));

// Baseline control: `null` = no pre-run tree (fallback attribution), else the
// pre-run check result the gate compares against. Every mirror gets its own
// root; the pre-run tree is the one the checkpoint pre-images are written into,
// the others are environment controls of the current tree.
let baselineResult: { text: string; failed: boolean } | null = null;
let mirrors = 0;
const preRunRoots = new Set<string>();
const isPreRunTree = (root: string): boolean => preRunRoots.has(root);
vi.mock("../../sub-agent/sub-agent-worktree.js", () => ({
  createSubAgentWorktree: async () =>
    baselineResult
      ? { repoRoot: "/r", root: `/mirror-${++mirrors}`, branch: "b", baseCommit: "c" }
      : { skipped: "test" },
  removeSubAgentWorktree: async () => undefined
}));

const { runDoneAttemptChecksGate, FULL_SUITE_DONE_BUDGET_MS } =
  await import("./finalize-turn-done-checks.js");
const AFFECTED_TESTS_RETRY_LIMIT = RECOVERY_BUDGETS.affectedTests.limit;
const PROJECT_COMPILE_RETRY_LIMIT = RECOVERY_BUDGETS.projectCompile.limit;

function setup(
  options: {
    mode?: string;
    tier?: string;
    files?: string[];
    ledger?: EvidenceLedger;
  } = {}
) {
  const abort = new AbortController();
  let attempts = 0;
  const host = {
    finalQaGateMode: options.mode ?? "proportional",
    responseMode: "code",
    workspaceRoot: "/nonexistent-root",
    transitionTurn: vi.fn(),
    history: { addSystemNoticeOnce: vi.fn() },
    emitTurnEndedToClient: vi.fn(),
    id: "agent",
    traceRecorder: undefined,
    submitInput: submitInputOf("submit"),
    turnState: { current: "verifying", isTerminal: () => false },
    preRunTree: {
      materializeCurrentRunPreImages: (root: string) => {
        preRunRoots.add(root);
        return { restored: 0, skipped: [] };
      }
    },
    recordRecovery: vi.fn((input: Record<string, unknown>, limit: number) => {
      attempts++;
      return { ...input, attempt: attempts, limit, allowed: attempts <= limit, scopeId: "s" };
    })
  };
  const loopCtx = {
    files: {
      filesModifiedThisSession: new Map(
        (options.files ?? ["src/a.ts"]).map((f) => [f, "workspace_replace"])
      )
    },
    evidenceLedger: options.ledger ?? new EvidenceLedger(),
    steering: new RunSteeringState(),
    output: new RunOutputState(),
    resolveDoneGateEvidenceTierSync: () => options.tier ?? "standard",
    armRecoveryMode: vi.fn()
  };
  const tctx = { loopCtx, abortSignal: abort.signal };
  const discard = vi.fn();
  const run = () =>
    runDoneAttemptChecksGate({
      host: host as never,
      tctx: tctx as never,
      discardCurrentAssistantTurn: discard,
      assistantText: "done"
    });
  return { host, loopCtx, discard, run, abort };
}

afterEach(() => {
  vi.restoreAllMocks();
  suiteScope = "affected";
  testLabel = "vitest-related";
  baselineResult = null;
  manifest = null;
  workspaceRunnablePreflight.mockReset();
  runUserCommand.mockReset();
  setStructuredRunControl.mockReset();
  stopWithAnswer.mockClear();
});

describe("affected tests completion gate", () => {
  it("passes through when the affected tests pass, and does not re-run an unchanged tree", async () => {
    runUserCommand.mockResolvedValue({ code: 0, stdout: "ok", stderr: "" });
    const { run } = setup();
    await expect(run()).resolves.toBeNull();
    await expect(run()).resolves.toBeNull();
    expect(runUserCommand).toHaveBeenCalledTimes(1);
  });

  it("reads a runner that found no tests as not run", async () => {
    testLabel = "pytest-related";
    runUserCommand.mockResolvedValue({ code: 5, stdout: "no tests ran in 0.01s", stderr: "" });
    const { run, discard, loopCtx } = setup();
    await expect(run()).resolves.toBeNull();
    expect(discard).not.toHaveBeenCalled();
    expect(loopCtx.evidenceLedger.all()).toEqual([]);
  });

  it("sends failing output back to the model and retries", async () => {
    runUserCommand.mockResolvedValue({
      code: 1,
      stdout: "",
      stderr: "FAIL src/a.test.ts > parser handles commas\n  at parse (src/a.ts:3:9)"
    });
    const { run, discard } = setup();
    const outcome = await run();
    expect(outcome).toMatchObject({ kind: "retry_turn" });
    expect(discard).toHaveBeenCalledWith("affected_tests_failed");
    expect(setStructuredRunControl).toHaveBeenCalledTimes(1);
    expect(setStructuredRunControl.mock.calls[0]?.[2]).toMatchObject({
      kind: "recovery-mode",
      mode: { kind: "verification_blocked" }
    });
    expect(String(setStructuredRunControl.mock.calls[0]?.[2]?.evidence)).toContain(
      "parser handles commas"
    );
  });

  it("does not hold Done on a run the OS sandbox denied something", async () => {
    runContainment = { helper: "sandbox-exec", offline: true };
    runUserCommand.mockResolvedValue({
      code: 1,
      stdout:
        "[ERROR] copying src/test/resources/cert/server.pfx to target/test-classes/cert/server.pfx failed with FileSystemException: target/test-classes/cert/server.pfx: Operation not permitted",
      stderr: ""
    });
    const { run, discard } = setup();
    await expect(run()).resolves.toBeNull();
    expect(discard).not.toHaveBeenCalled();
    runContainment = undefined;
  });

  it("ends as a harness stop once the budget is spent", async () => {
    runUserCommand.mockResolvedValue({
      code: 1,
      stdout: "",
      stderr: "FAIL still failing in src/a.ts"
    });
    const { run, loopCtx } = setup();
    const { filesModifiedThisSession: files } = loopCtx.files;
    for (let i = 0; i <= AFFECTED_TESTS_RETRY_LIMIT; i++) {
      files.set(`src/attempt-${i}.ts`, "workspace_replace");
      await run();
    }
    expect(stopWithAnswer).toHaveBeenCalledTimes(1);
  });

  it("stays out of the way for major (final tier owns it), host/off modes, docs-only changes and runner failures", async () => {
    runUserCommand.mockResolvedValue({ code: 1, stdout: "", stderr: "x" });
    await expect(setup({ tier: "major" }).run()).resolves.toBeNull();
    await expect(setup({ mode: "host" }).run()).resolves.toBeNull();
    await expect(setup({ mode: "off" }).run()).resolves.toBeNull();
    await expect(setup({ files: ["README.md"] }).run()).resolves.toBeNull();
    runUserCommand.mockResolvedValue(null);
    await expect(setup().run()).resolves.toBeNull();
  });
});

// Harness-SOTA-Gap 5.4: the whole-project compile/type check runs once per
// Done attempt (per write batch only where no language server covers the
// written files), before the affected tests.
describe("project compile floor at Done", () => {
  const failingTsc = JSON.stringify({
    success: false,
    summary: "Runnable preflight failed.",
    findings: [{ severity: "error", message: "src/a.ts(3,1): error TS2322" }]
  });
  const passingTsc = JSON.stringify({ success: true, summary: "typescript-check passed." });

  it("runs once, then not again on an unchanged tree, then the affected tests", async () => {
    manifest = "node";
    workspaceRunnablePreflight.mockResolvedValue(passingTsc);
    runUserCommand.mockResolvedValue({ code: 0, stdout: "ok", stderr: "" });
    const { run } = setup();
    await expect(run()).resolves.toBeNull();
    await expect(run()).resolves.toBeNull();
    expect(workspaceRunnablePreflight).toHaveBeenCalledTimes(1);
    expect(runUserCommand).toHaveBeenCalledTimes(1);
  });

  it("sends compile errors back before any test runs, and stops once its budget is spent", async () => {
    manifest = "node";
    workspaceRunnablePreflight.mockResolvedValue(failingTsc);
    const { run, discard } = setup();
    await expect(run()).resolves.toMatchObject({ kind: "retry_turn" });
    expect(discard).toHaveBeenCalledWith("project_compile_failed");
    expect(String(setStructuredRunControl.mock.calls[0]?.[2]?.evidence)).toContain("TS2322");
    expect(runUserCommand).not.toHaveBeenCalled();
    for (let i = 1; i < PROJECT_COMPILE_RETRY_LIMIT; i++) await run();
    await run();
    expect(stopWithAnswer).toHaveBeenCalledTimes(1);
  });

  it("skips without a manifest, for non-code changes, and for major (final tier owns it)", async () => {
    workspaceRunnablePreflight.mockResolvedValue(failingTsc);
    runUserCommand.mockResolvedValue({ code: 0, stdout: "", stderr: "" });
    await expect(setup().run()).resolves.toBeNull();
    manifest = "node";
    await expect(setup({ files: ["README.md"] }).run()).resolves.toBeNull();
    await expect(setup({ tier: "major" }).run()).resolves.toBeNull();
    expect(workspaceRunnablePreflight).not.toHaveBeenCalled();
  });
});

// Maintainer decision: block only on failures this run caused; a project that
// was already red is reported, never held hostage.
describe("only this run's own failures block Done", () => {
  const preExisting = JSON.stringify({
    success: false,
    summary: "Runnable preflight failed.",
    findings: [
      { severity: "error", message: "legacy/old.ts(9,1): error TS2304: Cannot find name 'x'." }
    ]
  });

  it("does not block when the pre-run tree fails the compile check the same way", async () => {
    manifest = "node";
    baselineResult = { text: "", failed: true };
    workspaceRunnablePreflight.mockResolvedValue(preExisting);
    runUserCommand.mockResolvedValue({ code: 0, stdout: "ok", stderr: "" });
    const { run } = setup();
    await expect(run()).resolves.toBeNull();
    // Satisfied for this content: the next attempt does not re-run it.
    await expect(run()).resolves.toBeNull();
    expect(workspaceRunnablePreflight).toHaveBeenCalledTimes(2); // post + baseline; none on the 2nd attempt
  });

  it("blocks with only the NEW errors when the run added some on top", async () => {
    manifest = "node";
    baselineResult = { text: "", failed: true };
    const both = JSON.stringify({
      success: false,
      findings: [
        { severity: "error", message: "legacy/old.ts(9,1): error TS2304: Cannot find name 'x'." },
        {
          severity: "error",
          message: "src/caller.ts(4,7): error TS2554: Expected 2 arguments, but got 1."
        }
      ]
    });
    workspaceRunnablePreflight.mockImplementation(async (root: string) =>
      isPreRunTree(root) ? preExisting : both
    );
    const { run } = setup();
    await expect(run()).resolves.toMatchObject({ kind: "retry_turn" });
    const evidence = String(setStructuredRunControl.mock.calls[0]?.[2]?.evidence);
    expect(evidence).toContain("TS2554");
    expect(evidence).not.toContain("TS2304");
  });

  it("treats every failure as own when the check passed before this run", async () => {
    manifest = null;
    baselineResult = { text: "", failed: false };
    runUserCommand.mockImplementation(async (_c: string, _a: string[], root: string) =>
      isPreRunTree(root)
        ? { code: 0, stdout: "ok", stderr: "" }
        : { code: 1, stdout: "", stderr: "boom" }
    );
    const { run } = setup();
    await expect(run()).resolves.toMatchObject({ kind: "retry_turn" });
  });

  it("compares with a mirror run the sandbox denied instead of dropping the baseline", async () => {
    manifest = null;
    baselineResult = { text: "", failed: true };
    runContainment = { helper: "sandbox-exec", offline: true };
    const failingTest = "FAIL src/a.test.ts > builds the native module";
    runUserCommand.mockImplementation(async (_c: string, _a: string[], root: string) =>
      root === "/nonexistent-root"
        ? {
            code: 1,
            stdout: "",
            stderr: `${failingTest}\n  ImportError: dlopen(/cache/build/mod.so) failed`
          }
        : {
            code: 1,
            stdout: "",
            stderr: `${failingTest}\n  PermissionError: [Errno 1] Operation not permitted: '/cache/build/mod.c'`
          }
    );
    const { run, discard } = setup({ files: ["src/a.ts", "src/a.test.ts"] });
    await expect(run()).resolves.toBeNull();
    expect(discard).not.toHaveBeenCalled();
    expect(runUserCommand).toHaveBeenCalledTimes(3); // live, pre-run tree, control
    runContainment = undefined;
  });

  it("without a baseline, fails open on failures that name no changed file", async () => {
    manifest = null;
    runUserCommand.mockResolvedValue({
      code: 1,
      stdout: "",
      stderr: "FAIL legacy/old.test.ts > broken since 2024"
    });
    const { run } = setup();
    await expect(run()).resolves.toBeNull();
  });
});

describe("an aborted run at Done", () => {
  it("does not run the affected tests after a compile check the user cancelled", async () => {
    manifest = "node";
    const { run, abort } = setup();
    workspaceRunnablePreflight.mockImplementation(async () => {
      abort.abort();
      return JSON.stringify({ success: false, summary: "cut short", findings: [] });
    });
    await expect(run()).resolves.toBeNull();
    expect(runUserCommand).not.toHaveBeenCalled();
    expect(setStructuredRunControl).not.toHaveBeenCalled();
  });
});

describe("the full suite's Done budget", () => {
  function clock() {
    let now = 1_700_000_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    return (ms: number) => {
      now += ms;
    };
  }
  const green = { code: 0, stdout: "ok", stderr: "" };

  it("a cancelled full run is not an overrun: the next attempt runs the suite again", async () => {
    suiteScope = "full";
    const advance = clock();
    const ledger = new EvidenceLedger();
    const first = setup({ ledger });
    runUserCommand.mockImplementationOnce(async () => {
      advance(FULL_SUITE_DONE_BUDGET_MS + 1);
      first.abort.abort();
      return null;
    });
    await expect(first.run()).resolves.toBeNull();
    runUserCommand.mockResolvedValue(green);
    await expect(setup({ ledger }).run()).resolves.toBeNull();
    expect(runUserCommand).toHaveBeenCalledTimes(2);
  });

  it("a full run that completed over budget is skipped next time, until the record expires", async () => {
    suiteScope = "full";
    const advance = clock();
    const ledger = new EvidenceLedger();
    runUserCommand.mockImplementation(async () => {
      advance(FULL_SUITE_DONE_BUDGET_MS + 1);
      return green;
    });
    await setup({ ledger }).run();
    expect(runUserCommand).toHaveBeenCalledTimes(1);
    // New content, so only the overrun record can keep the suite out.
    await setup({ ledger, files: ["src/b.ts"] }).run();
    expect(runUserCommand).toHaveBeenCalledTimes(1);

    advance(Math.max(...ledger.all().map((r) => r.identity.ttl ?? 0)) + 1);
    await setup({ ledger, files: ["src/c.ts"] }).run();
    expect(runUserCommand).toHaveBeenCalledTimes(2);
  });

  it("a fast full run is never marked, and the overrun does not leak to other ledgers", async () => {
    suiteScope = "full";
    const advance = clock();
    runUserCommand.mockImplementation(async () => {
      advance(1_000);
      return green;
    });
    await setup().run();
    await setup({ files: ["src/b.ts"] }).run();
    expect(runUserCommand).toHaveBeenCalledTimes(2);

    runUserCommand.mockImplementation(async () => {
      advance(FULL_SUITE_DONE_BUDGET_MS + 1);
      return green;
    });
    await setup({ files: ["src/c.ts"] }).run();
    await setup({ files: ["src/d.ts"] }).run();
    expect(runUserCommand).toHaveBeenCalledTimes(4);
  });
});

describe("a red affected-tests check that is not a regression of this run", () => {
  const failing = {
    code: 1,
    stdout: "",
    stderr: "FAIL src/a.test.ts > parser handles commas\n  expected 2, received 1"
  };

  it("delivers with a note when every changed testable source is a test file", async () => {
    runUserCommand.mockResolvedValue(failing);
    const { run, host, discard, loopCtx } = setup({ files: ["src/a.test.ts", "README.md"] });
    const outcome = await run();
    expect((outcome as { kind: string }).kind).toBe("complete");
    expect(discard).not.toHaveBeenCalledWith("affected_tests_failed");
    expect(setStructuredRunControl).not.toHaveBeenCalled();
    expect(host.recordRecovery).not.toHaveBeenCalled();
    expect(host.emitTurnEndedToClient).toHaveBeenCalledTimes(1);
    const answer = String(host.emitTurnEndedToClient.mock.calls[0]?.[0]);
    expect(answer).toContain("[failing] Affected tests (vitest-related)");
    expect(answer).toContain("parser handles commas");
    expect(loopCtx.evidenceLedger.all().map((r) => [r.checkId, r.outcome])).toEqual([
      ["affected_tests", "fail"]
    ]);
  });

  it("delivers with a note once the run has read the failure and left the tree as it was", async () => {
    runUserCommand.mockResolvedValue(failing);
    const { run, host } = setup();
    await expect(run()).resolves.toMatchObject({ kind: "retry_turn" });
    expect(((await run()) as { kind: string }).kind).toBe("complete");
    expect(host.recordRecovery).toHaveBeenCalledTimes(1);
    expect(stopWithAnswer).not.toHaveBeenCalled();
    expect(String(host.emitTurnEndedToClient.mock.calls[0]?.[0])).toContain(
      "parser handles commas"
    );
  });

  it("still blocks when a non-test source changed beside the test", async () => {
    runUserCommand.mockResolvedValue(failing);
    const { run, discard } = setup({ files: ["src/a.test.ts", "src/a.ts"] });
    await expect(run()).resolves.toMatchObject({ kind: "retry_turn" });
    expect(discard).toHaveBeenCalledWith("affected_tests_failed");
  });

  it("still blocks the compile floor when only test files changed", async () => {
    manifest = "node";
    workspaceRunnablePreflight.mockResolvedValue(
      JSON.stringify({
        success: false,
        findings: [{ severity: "error", message: "src/a.test.ts(3,1): error TS2322" }]
      })
    );
    const { run } = setup({ files: ["src/a.test.ts"] });
    await expect(run()).resolves.toMatchObject({ kind: "retry_turn" });
    expect(runUserCommand).not.toHaveBeenCalled();
  });
});
