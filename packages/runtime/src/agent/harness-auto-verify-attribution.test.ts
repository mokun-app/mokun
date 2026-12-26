import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { EvidenceLedger } from "./evidence/evidence-ledger.js";

const failing = JSON.stringify({
  success: false,
  summary: "Runnable preflight failed.",
  findings: [{ severity: "error", message: "old.ts(1,1): error TS2304" }]
});
// Every mirror gets its own root; the pre-run tree is the one the checkpoint
// pre-images are written into, the others are environment controls.
let mirrors = 0;
const preRunRoots = new Set<string>();
const isPreRunTree = (root: string): boolean => preRunRoots.has(root);
const isMirror = (root: string): boolean => root.startsWith("/mirror-");
const preflight = vi.hoisted(() => vi.fn());
vi.mock("../tools/runnable-preflight.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../tools/runnable-preflight.js")>()),
  workspaceRunnablePreflight: preflight
}));
vi.mock("./sub-agent/sub-agent-worktree.js", () => ({
  createSubAgentWorktree: async () => ({ root: `/mirror-${++mirrors}` }),
  removeSubAgentWorktree: async () => undefined
}));

const { runHarnessAutoVerification } = await import("./harness-auto-verify.js");
const { autoVerifyFailuresResolvedPredicate } = await import("./harness-auto-verify-report.js");
const { createBaselineMemo } = await import("./turn/run/done-check-baseline.js");
const { createQaGateState, latestEvidenceOutcome } = await import("./qa-gate.js");

// Maintainer decision: the final tier blocks only on failures this run caused.
describe("final-tier attribution of whole-project checks", () => {
  beforeEach(() => {
    preflight.mockReset();
    preflight.mockResolvedValue(failing);
  });

  async function run(attributeFailure?: () => Promise<string[]>, evidenceLedger?: EvidenceLedger) {
    const root = await makeTempDir("mokun-final-attr-");
    await writeFile(path.join(root, "package.json"), "{}");
    await writeFile(path.join(root, "a.ts"), "export const a = 1;\n");
    return runHarnessAutoVerification({
      workspaceRoot: root,
      changedFiles: ["a.ts"],
      state: createQaGateState(),
      milestone: "final",
      registryToolNames: [],
      explicitChecks: ["stack_runnable_preflight"],
      ...(attributeFailure ? { attributeFailure } : {}),
      ...(evidenceLedger ? { evidenceLedger } : {})
    });
  }

  it("passes when every failure predates the run", async () => {
    const report = await run(async () => []);
    expect(report.allPassed).toBe(true);
    expect(report.results[0]?.summary).toContain("existed before this run");
  });

  it("does not block Done yet never books the pre-existing failure as a pass", async () => {
    const evidenceLedger = new EvidenceLedger();
    const report = await run(async () => [], evidenceLedger);
    expect(report.allPassed).toBe(true);
    const record = evidenceLedger.all().find((r) => r.checkId === "stack_runnable_preflight");
    expect(record?.outcome).toBe("partial");
    expect(record?.preexisting).toBe(true);
    expect(latestEvidenceOutcome(evidenceLedger, "stack_runnable_preflight")?.outcome).not.toBe(
      "pass"
    );
    // Gates keyed on "no failure of this run's making" stay satisfied.
    const failed = [{ check: "stack_runnable_preflight" as const }];
    expect(autoVerifyFailuresResolvedPredicate(evidenceLedger, failed)()).toBe(true);
  });

  it("books the run's own failures as fail", async () => {
    const evidenceLedger = new EvidenceLedger();
    await run(async () => ["a.ts(3,1): error TS2322"], evidenceLedger);
    expect(
      evidenceLedger.all().find((r) => r.checkId === "stack_runnable_preflight")?.outcome
    ).toBe("fail");
  });

  it("still fails on the run's own failures, and without an attributor", async () => {
    expect((await run(async () => ["a.ts(3,1): error TS2322"])).allPassed).toBe(false);
    expect((await run()).allPassed).toBe(false);
  });
});

describe("mid-run attribution of whole-project checks", () => {
  const green = JSON.stringify({ success: true, summary: "ok", findings: [] });
  const preRunTree = {
    materializeCurrentRunPreImages: (root: string) => {
      preRunRoots.add(root);
      return { restored: 0, skipped: [] };
    }
  };

  beforeEach(() => {
    preflight.mockReset();
  });

  // Without a ledger every batch re-runs the check, as when earlier evidence is stale.
  function setup(baselineResult: string, useLedger = true) {
    preflight.mockImplementation(async (root: string) =>
      isPreRunTree(root) ? baselineResult : failing
    );
    const memo = createBaselineMemo();
    const ledger = new EvidenceLedger();
    const postWrite = async () => {
      const root = await makeTempDir("mokun-post-write-attr-");
      await writeFile(path.join(root, "package.json"), "{}");
      await writeFile(path.join(root, "a.ts"), "export const a = 1;\n");
      return runHarnessAutoVerification({
        workspaceRoot: root,
        changedFiles: ["a.ts"],
        state: createQaGateState(),
        milestone: "post_write",
        registryToolNames: [],
        explicitChecks: ["stack_runnable_preflight"],
        ...(useLedger ? { evidenceLedger: ledger } : {}),
        baselineMemo: memo,
        attributionHost: {
          workspaceRoot: root,
          preRunTree
        }
      });
    };
    return { postWrite, ledger };
  }

  it("does not blame a failure the project already had before the run", async () => {
    const { postWrite, ledger } = setup(failing);
    const report = await postWrite();
    expect(report.allPassed).toBe(true);
    expect(report.results[0]).toMatchObject({ success: true });
    expect(report.message).not.toContain("Primary failure");
    expect(report.message).toContain("existed before this run");
    const record = ledger.all().find((r) => r.checkId === "stack_runnable_preflight");
    expect(record?.outcome).toBe("partial");
    expect(record?.preexisting).toBe(true);
  });

  it("takes the baseline once per run, not once per write batch", async () => {
    const { postWrite } = setup(failing, false);
    await postWrite();
    await postWrite();
    await postWrite();
    expect(preflight.mock.calls.filter(([root]) => !isMirror(root as string))).toHaveLength(3);
    const baselineRuns = preflight.mock.calls.filter(([root]) => isPreRunTree(root as string));
    expect(baselineRuns).toHaveLength(1);
  });

  it("keeps a failure the run caused blocking when the baseline was green", async () => {
    const { postWrite, ledger } = setup(green);
    const report = await postWrite();
    expect(report.allPassed).toBe(false);
    expect(report.message).toContain("Primary failure: stack_runnable_preflight");
    expect(ledger.all().find((r) => r.checkId === "stack_runnable_preflight")?.outcome).toBe(
      "fail"
    );
  });
});
