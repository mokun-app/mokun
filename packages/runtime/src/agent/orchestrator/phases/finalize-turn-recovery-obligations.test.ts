import { describe, expect, it } from "vitest";
import { createQaGateState } from "../../qa-gate.js";
import { EvidenceLedger } from "../../evidence/evidence-ledger.js";
import type { EvidenceOutcome } from "../../evidence/types.js";
import { collectRecoveryObligationBlockers } from "./finalize-turn-recovery-obligations.js";

/** One check run the model asked for, booked the way the post-effects book it. */
function modelRun(
  ledger: EvidenceLedger,
  checkId: string,
  outcome: EvidenceOutcome,
  summary: string,
  extra: { target?: string; writeEpoch?: number; model?: boolean } = {}
): void {
  ledger.append({
    checkId,
    checkVersion: "1",
    subject: [],
    outcome,
    summary,
    identity: { epoch: "workspace", subjectHashes: {}, checkArgsHash: "spec" },
    ...(extra.model === false
      ? {}
      : {
          call: {
            argsHash: "args",
            ...(extra.target ? { target: extra.target } : {}),
            writeEpoch: extra.writeEpoch ?? 4
          }
        })
  });
}

const blockersOf = (ledger: EvidenceLedger, epoch = 4) =>
  collectRecoveryObligationBlockers(createQaGateState(), ledger, epoch);

describe("collectRecoveryObligationBlockers", () => {
  it("names an unresolved blocked write", () => {
    const state = createQaGateState();
    state.anchorRecoveryRequired = true;
    state.anchorRecoveryPath = "src/app.ts";
    expect(
      collectRecoveryObligationBlockers(state, new EvidenceLedger(), 0).some(
        (line) => line.includes("[WRITE RECOVERY]") && line.includes("src/app.ts")
      )
    ).toBe(true);
  });

  it("drops the write blocker once the recovery is complete", () => {
    const state = createQaGateState();
    state.anchorRecoveryRequired = false;
    expect(collectRecoveryObligationBlockers(state, new EvidenceLedger(), 0)).toEqual([]);
  });

  it("names an open skill build recovery", () => {
    const state = createQaGateState();
    state.skillBuildRecoveryOpen = true;
    state.skillBuildRecoverySummary = "[SKILL BUILD RECOVERY] blocking issue";
    expect(
      collectRecoveryObligationBlockers(state, new EvidenceLedger(), 0).some((line) =>
        line.includes("[SKILL BUILD RECOVERY]")
      )
    ).toBe(true);
  });

  it("holds a red browser verify while the tree is unchanged", () => {
    const ledger = new EvidenceLedger();
    modelRun(ledger, "workspace_browser_verify", "fail", "#total is null", { target: "a.html" });
    const blockers = blockersOf(ledger);
    expect(blockers).toHaveLength(1);
    expect(blockers[0]).toContain("[FAILED CHECK]");
    expect(blockers[0]).toContain("#total is null");
  });

  it("drops the red check once something was written after it", () => {
    const ledger = new EvidenceLedger();
    modelRun(ledger, "workspace_browser_verify", "fail", "#total is null", { target: "a.html" });
    expect(blockersOf(ledger, 5)).toEqual([]);
  });

  it("clears the red check when a later run of the same page passes or is waived", () => {
    for (const outcome of ["pass", "skip", "partial"] as const) {
      const ledger = new EvidenceLedger();
      modelRun(ledger, "workspace_browser_verify", "fail", "red", { target: "a.html" });
      modelRun(ledger, "workspace_browser_verify", outcome, "later", { target: "a.html" });
      expect(blockersOf(ledger)).toEqual([]);
    }
  });

  it("keeps the red check when the later run is unreadable", () => {
    const ledger = new EvidenceLedger();
    modelRun(ledger, "workspace_browser_verify", "fail", "red", { target: "a.html" });
    modelRun(ledger, "workspace_browser_verify", "unknown", "unreadable", { target: "a.html" });
    expect(blockersOf(ledger)).toHaveLength(1);
  });

  it("lets a run with a named page answer a red run that named none", () => {
    const ledger = new EvidenceLedger();
    modelRun(ledger, "workspace_browser_verify", "fail", "red");
    modelRun(ledger, "workspace_browser_verify", "pass", "green", { target: "index.html" });
    expect(blockersOf(ledger)).toEqual([]);
  });

  it("names two red pages, and a green page does not clear another page's red", () => {
    const ledger = new EvidenceLedger();
    modelRun(ledger, "workspace_browser_verify", "fail", "a is red", { target: "a.html" });
    modelRun(ledger, "workspace_browser_verify", "fail", "b is red", { target: "b.html" });
    modelRun(ledger, "workspace_browser_verify", "pass", "c is green", { target: "c.html" });
    expect(blockersOf(ledger).map((line) => /(a|b) is red/.exec(line)?.[0])).toEqual([
      "a is red",
      "b is red"
    ]);
    modelRun(ledger, "workspace_browser_verify", "pass", "a fixed", { target: "a.html" });
    expect(blockersOf(ledger)).toHaveLength(1);
  });

  it("lets a corrected re-run clear the red whatever arguments it carries", () => {
    const ledger = new EvidenceLedger();
    modelRun(ledger, "workspace_browser_verify", "fail", "wrong assertion", { target: "a.html" });
    ledger.append({
      checkId: "workspace_browser_verify",
      checkVersion: "1",
      subject: [],
      outcome: "pass",
      summary: "corrected",
      identity: { epoch: "workspace", subjectHashes: {}, checkArgsHash: "spec" },
      call: { argsHash: "other-args", target: "a.html", writeEpoch: 4 }
    });
    expect(blockersOf(ledger)).toEqual([]);
  });

  it("reports a repeated red of one page once", () => {
    const ledger = new EvidenceLedger();
    modelRun(ledger, "workspace_browser_verify", "fail", "first", { target: "a.html" });
    modelRun(ledger, "workspace_browser_verify", "fail", "second", { target: "a.html" });
    const blockers = blockersOf(ledger);
    expect(blockers).toHaveLength(1);
    expect(blockers[0]).toContain("second");
  });

  it("ignores checks the harness ran itself and red runs of another tree", () => {
    const ledger = new EvidenceLedger();
    modelRun(ledger, "workspace_browser_verify", "fail", "harness run", { model: false });
    modelRun(ledger, "workspace_browser_verify", "fail", "older tree", { writeEpoch: 3 });
    expect(blockersOf(ledger)).toEqual([]);
  });

  it("leaves heuristic scans and unreadable results out", () => {
    const ledger = new EvidenceLedger();
    modelRun(ledger, "workspace_quality_scan", "fail", "god file");
    modelRun(ledger, "workspace_perf_scan", "fail", "slow");
    expect(blockersOf(ledger)).toEqual([]);
    modelRun(ledger, "workspace_verify_project", "fail", "tsc: 2 errors");
    modelRun(ledger, "workspace_verify_project", "unknown", "unreadable");
    expect(blockersOf(ledger)[0]).toContain("tsc: 2 errors");
  });
});
