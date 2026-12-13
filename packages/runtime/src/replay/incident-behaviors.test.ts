/**
 * Executable regression nets for the incident corpus (L10).
 *
 * Tool-args replay (incident-corpus.test.ts) covers incidents expressible as a
 * single tool call through the airlock (01–03). The incidents below live in
 * other planes — memory lifecycle, ToolCallRecord projection, evidence-gated
 * done, policy dedupe, gate semantics — so each gets one direct assertion
 * against the subsystem that fixed it. Fixture ids match fixtures/incidents/.
 */
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { MemoryService } from "../memory/memory-service.js";
import { projectToolCallTransitions } from "../agent/tool-call-record.js";
import { HarnessPolicyEngine } from "../agent/policy/policy-engine.js";
import { DEFAULT_GUARD_REGISTRY } from "../agent/policy/guard-registry.js";
import { EvidenceLedger } from "../agent/evidence/evidence-ledger.js";
import { recordVerificationEvidence } from "../agent/evidence/verification-evidence.js";
import { createQaGateState } from "../agent/qa-gate.js";
import { evaluateSliceAcceptanceFromEvidence } from "../agent/slice-acceptance.js";
import { checkBlocksDone, planHarnessAutoChecksFromEvidence } from "../agent/harness-check-plan.js";
import {
  buildOutstandingVerificationPlan,
  type VerificationSniff
} from "../agent/verification-router.js";
import { makeTempDir } from "@mokun/core/test-support";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) await cleanups.pop()!();
});

async function tempWorkspace(prefix: string): Promise<string> {
  const root = await makeTempDir(prefix);
  cleanups.push(() => rm(root, { recursive: true, force: true }));
  return root;
}

describe("incident behaviors — 04 phantom-memory-counts", () => {
  it("soft-deleted memories vanish from totals and category counts alike (L6)", async () => {
    const root = await tempWorkspace("mokun-incident-04-");
    await mkdir(root, { recursive: true });
    const service = new MemoryService({ dbPath: path.join(root, "mem.db") });
    const { record } = service.create({
      workspaceHash: "incident-04",
      sessionId: "s1",
      category: "context",
      topic: "cleared",
      content: "memory the user clears",
      source: "agent-tool",
      confidence: 0.9
    });
    service.softDelete(record.id, "cleared by user");
    const stats = service.getStatistics("incident-04");
    expect(stats.total).toBe(0);
    expect(stats.byCategory.context ?? 0).toBe(0);
  });
});

describe("incident behaviors — 05 double-action-spinner", () => {
  it("replaying duplicated lifecycle transitions projects a single finished record (L6)", () => {
    const at = Date.now();
    // A crash/reconnect replays the same transitions twice — the projection
    // must stay idempotent instead of forcing GUI merge heuristics.
    const transitions = [
      { type: "created" as const, id: "c1", toolName: "workspace_create", arguments: "{}", at },
      { type: "started" as const, id: "c1", at: at + 1 },
      { type: "finished" as const, id: "c1", result: "ok", at: at + 2 }
    ];
    const records = projectToolCallTransitions([...transitions, ...transitions]);
    expect(records).toHaveLength(1);
    expect(records[0]?.status).toBe("finished");
  });
});

describe("incident behaviors — 08 missing-import-shipped-done", () => {
  it("a missing import is caught by Done-blocking fact checks that stay planned until they pass (L7)", async () => {
    // The strict done gate is gone: Done is held only by fact checks
    // (`checkBlocksDone`). A page importing a module that does not exist must
    // put an integration fact check on the final plan, and that check stays
    // outstanding until fresh pass evidence exists.
    const root = await tempWorkspace("mokun-incident-08-");
    await writeFile(
      path.join(root, "index.html"),
      '<!doctype html><canvas></canvas><script type="module">import "./missing.js"; requestAnimationFrame(()=>{});</script>\n'
    );
    const ledger = new EvidenceLedger();
    const changedFiles = ["index.html"];
    const plan = () =>
      buildOutstandingVerificationPlan({
        workspaceRoot: root,
        changedFiles,
        registryToolNames: ["workspace_browser_verify"],
        state: createQaGateState(),
        evidenceLedger: ledger,
        evidenceTier: "major"
      });

    const before = (await plan()).autoChecks;
    expect(before).toContain("workspace_asset_integration_check");
    expect(before).toContain("workspace_integration_check");
    expect(checkBlocksDone("workspace_integration_check")).toBe(true);
    // Heuristic findings (asset wiring, browser evidence) are reported, never what holds Done.
    expect(checkBlocksDone("workspace_asset_integration_check")).toBe(false);
    expect(checkBlocksDone("behavioral_verify")).toBe(false);

    await recordVerificationEvidence({
      ledger,
      workspaceRoot: root,
      subjects: changedFiles,
      results: [
        { name: "workspace_asset_integration_check", content: JSON.stringify({ success: false }) }
      ]
    });
    expect((await plan()).autoChecks).toContain("workspace_asset_integration_check");

    await recordVerificationEvidence({
      ledger,
      workspaceRoot: root,
      subjects: changedFiles,
      results: [
        { name: "workspace_asset_integration_check", content: JSON.stringify({ success: true }) }
      ]
    });
    expect((await plan()).autoChecks).not.toContain("workspace_asset_integration_check");
  });
});

describe("incident behaviors — 11 guard-nudge-spam", () => {
  it("nudges fire once per (guardId, subject) (L4/§5.4)", () => {
    // No production guard is nudge-tier today; register one to pin the tier's contract.
    DEFAULT_GUARD_REGISTRY.set("test_nudge", {
      id: "test_nudge",
      tier: "nudge",
      strictnessClass: "fragile_baseline",
      evidence: { kind: "incident", note: "test fixture" },
      description: "test nudge"
    });
    try {
      const engine = new HarnessPolicyEngine();
      const nudge = {
        guardId: "test_nudge",
        subject: "src/app.ts",
        refusal: { code: "test_guard", body: "check impact" }
      };
      expect(engine.evaluate(nudge).verdict.kind).toBe("nudge");
      expect(engine.evaluate(nudge).verdict.kind).toBe("pass");
    } finally {
      DEFAULT_GUARD_REGISTRY.delete("test_nudge");
    }
  });

  it("keeps a sticky recoverable block hard on repeat, with no incident", () => {
    const engine = new HarnessPolicyEngine();
    const block = {
      guardId: "workspace_create_existing",
      subject: "src/app.ts",
      refusal: { code: "test_guard", body: "file exists" },
      remedy: { description: "use an edit tool", verifiable: () => true },
      context: { evidence: { existingTarget: true } }
    };
    expect(engine.evaluate(block).verdict.kind).toBe("recoverable_block");
    expect(engine.evaluate(block).verdict.kind).toBe("recoverable_block");
    expect(engine.incidents()).toHaveLength(0);
  });

  it("records an incident when a recoverable block arrives without a verifiable remedy", () => {
    // The demote-to-steer path for *repeated* recoverable blocks currently has
    // no live guard: every recoverable_block in guard-registry.ts is
    // stickyRecoverable, so `count > 1` never demotes. The unverifiable-remedy
    // branch is the one that still fires, and it is what this covers. If a
    // non-sticky recoverable guard is ever added, assert its demote here too.
    const engine = new HarnessPolicyEngine();
    const decision = engine.evaluate({
      guardId: "workspace_create_existing",
      subject: "src/app.ts",
      refusal: { code: "test_guard", body: "file exists" },
      remedy: { description: "no way to check this", verifiable: () => false },
      context: { evidence: { existingTarget: true } }
    });
    expect(decision.verdict.kind).toBe("steer");
    expect(engine.incidents().some((i) => i.reason === "unverifiable_remedy")).toBe(true);
  });
});

describe("incident behaviors — 12 slice-acceptance-ran-passed", () => {
  it("a failed check run never satisfies slice acceptance (L7)", async () => {
    const root = await tempWorkspace("mokun-incident-12-");
    await writeFile(path.join(root, "app.ts"), "export const app = true;\n");
    const ledger = new EvidenceLedger();
    await recordVerificationEvidence({
      ledger,
      workspaceRoot: root,
      subjects: ["app.ts"],
      results: [{ name: "workspace_verify_project", content: JSON.stringify({ success: false }) }]
    });
    const result = await evaluateSliceAcceptanceFromEvidence({
      slice: {
        id: "s1",
        title: "Slice",
        allowedPatterns: ["*"],
        acceptanceChecks: [],
        requiredHarnessChecks: ["workspace_verify_project"]
      },
      ledger,
      workspaceRoot: root,
      changedFiles: ["app.ts"]
    });
    expect(result.satisfied).toBe(false);
  });
});

describe("incident behaviors — 13 failed-verify-never-replanned", () => {
  it("a failed workspace_verify_project stays planned until a fresh pass exists (L7)", async () => {
    const root = await tempWorkspace("mokun-incident-13-");
    await writeFile(path.join(root, "a.ts"), "export const a = 1;\n");
    await writeFile(path.join(root, "b.ts"), "export const b = 2;\n");
    const sniff: VerificationSniff = {
      changedCodeFiles: ["a.ts", "b.ts"],
      changedWebFiles: [],
      servedSources: [],
      needsInteractivePerfScan: false,
      needsVanillaWebChecks: false,
      needsPresentationWebChecks: false,
      hasBrowserQaTool: false
    };
    const ledger = new EvidenceLedger();
    await recordVerificationEvidence({
      ledger,
      workspaceRoot: root,
      subjects: ["a.ts", "b.ts"],
      results: [{ name: "workspace_verify_project", content: JSON.stringify({ success: false }) }]
    });
    const planned = await planHarnessAutoChecksFromEvidence({
      milestone: "final",
      sniff,
      registryToolNames: [],
      changedFiles: ["a.ts", "b.ts"],
      workspaceRoot: root,
      ledger
    });
    expect(planned).toContain("workspace_verify_project");

    await recordVerificationEvidence({
      ledger,
      workspaceRoot: root,
      subjects: ["a.ts", "b.ts"],
      results: [{ name: "workspace_verify_project", content: JSON.stringify({ success: true }) }]
    });
    const replanned = await planHarnessAutoChecksFromEvidence({
      milestone: "final",
      sniff,
      registryToolNames: [],
      changedFiles: ["a.ts", "b.ts"],
      workspaceRoot: root,
      ledger
    });
    expect(replanned).not.toContain("workspace_verify_project");
  });
});

describe("incident behaviors — 14 acceptance-contract-merges-forever", () => {
  it("nothing derives or merges acceptance criteria from user text any more (§6.4)", async () => {
    // The class is closed by subtraction: the contract file is a legacy read
    // (workplan migration + candidate verifier); no submit writes or merges it.
    const contractModule = await import("../agent/acceptance-contract.js");
    expect(Object.keys(contractModule).sort()).toEqual([
      "ACCEPTANCE_CONTRACT_REL",
      "loadAcceptanceContract"
    ]);
  });
});
