import { rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { EvidenceLedger } from "./evidence/evidence-ledger.js";
import { runHarnessAutoVerification } from "./harness-auto-verify.js";
import { autoVerifyFailuresResolvedPredicate } from "./harness-auto-verify-report.js";
import { createQaGateState } from "./qa-gate.js";
import { makeTempDir } from "@mokun/core/test-support";

function record(
  ledger: EvidenceLedger,
  checkId: string,
  outcome: "pass" | "fail",
  at: number,
  subject: string[] = ["src/app.ts"]
) {
  ledger.append({
    checkId,
    checkVersion: "1",
    subject,
    outcome,
    summary: `${checkId} ${outcome}`,
    at,
    identity: {
      subjectHashes: {},
      checkArgsHash: "x",
      epoch: "submit-1"
    }
  });
}

describe("auto-verify failure control resolution", () => {
  it("resolves once every failed check has newer passing evidence from any producer", () => {
    const ledger = new EvidenceLedger();
    record(ledger, "workspace_quality_scan", "fail", 1);
    record(ledger, "workspace_contract_check", "fail", 1);
    const resolved = autoVerifyFailuresResolvedPredicate(ledger, [
      { check: "workspace_quality_scan" },
      { check: "workspace_contract_check" }
    ]);
    expect(resolved()).toBe(false);
    // e.g. post-write auto-verify turned one check green…
    record(ledger, "workspace_quality_scan", "pass", 2);
    expect(resolved()).toBe(false);
    // …and a workspace_verify_project run turned the other one green.
    record(ledger, "workspace_contract_check", "pass", 3);
    expect(resolved()).toBe(true);
  });

  it("keys resolution per (check, subject): a pass on one file does not retire another file's failure", () => {
    const ledger = new EvidenceLedger();
    record(ledger, "workspace_quality_scan", "fail", 1, ["src/a.ts", "src/b.ts"]);
    const resolved = autoVerifyFailuresResolvedPredicate(ledger, [
      { check: "workspace_quality_scan" }
    ]);
    record(ledger, "workspace_quality_scan", "pass", 2, ["src/a.ts"]);
    expect(resolved()).toBe(false);
    record(ledger, "workspace_quality_scan", "pass", 3, ["src/b.ts"]);
    expect(resolved()).toBe(true);
    // A newer failure on a covered file reopens it.
    record(ledger, "workspace_quality_scan", "fail", 4, ["src/b.ts"]);
    expect(resolved()).toBe(false);
  });

  it("never resolves an empty failure list by accident", () => {
    expect(autoVerifyFailuresResolvedPredicate(new EvidenceLedger(), [])()).toBe(false);
  });
});

describe("auto-verify cancel", () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await makeTempDir("mokun-auto-verify-abort-");
    await writeFile(path.join(tmpDir, "index.html"), "<!doctype html><html></html>", "utf8");
  });

  afterEach(async () => {
    await rm(tmpDir, { recursive: true, force: true });
  });

  it("returns an aborted report without results or evidence when cancelled", async () => {
    const ledger = new EvidenceLedger();
    const controller = new AbortController();
    const pending = runHarnessAutoVerification({
      workspaceRoot: tmpDir,
      changedFiles: ["index.html"],
      state: createQaGateState(),
      milestone: "final",
      registryToolNames: ["workspace_verify_project"],
      explicitChecks: ["workspace_consistency_check"],
      evidenceLedger: ledger,
      abortSignal: controller.signal
    });
    controller.abort();
    const report = await pending;
    expect(report.aborted).toBe(true);
    expect(report.allPassed).toBe(false);
    expect(report.results).toEqual([]);
    expect(ledger.all()).toEqual([]);
  });
});
