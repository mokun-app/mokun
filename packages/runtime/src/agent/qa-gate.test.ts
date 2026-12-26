import { describe, expect, it } from "vitest";
import { buildOutstandingVerificationPlan } from "./verification-router.js";
import {
  createQaGateState,
  formatProjectMapRequirement,
  formatQaGateFailureStop,
  isBrowserQaToolName,
  summarizeQaFailureForUser
} from "./qa-gate.js";
import { RECOVERY_BUDGETS } from "./turn/run/recovery-budgets.js";

const MAX_QA_GATE_ABSOLUTE = RECOVERY_BUDGETS.qaGate.absoluteLimit;
const MAX_QA_GATE_NUDGES = RECOVERY_BUDGETS.qaGate.limit;
const OPEN_WORK_STALLED_LIMIT = RECOVERY_BUDGETS.qaGate.openWorkStalledLimit;

describe("qa-gate", () => {
  it("createQaGateState holds only open recovery obligations", () => {
    const state = createQaGateState();
    expect(state).toEqual({
      anchorRecoveryRequired: false,
      skillBuildRecoveryOpen: false
    });
  });

  it("buildOutstandingVerificationPlan lists auto checks for multi-file edits", async () => {
    const plan = await buildOutstandingVerificationPlan({
      workspaceRoot: process.cwd(),
      changedFiles: ["src/a.ts", "src/b.ts"],
      registryToolNames: [],
      state: createQaGateState()
    });
    expect(plan.autoChecks).toContain("workspace_consistency_check");
    expect(plan.autoChecks).toContain("workspace_quality_scan");
    // The plan carries no model-facing fix messages any more — only checks.
    expect(Object.keys(plan)).toEqual(["autoChecks"]);
  });

  it("uses shared verification builders for recurring guidance", () => {
    expect(formatProjectMapRequirement("Duplicate routes")).toContain("[PROJECT MAP CHECK]");
  });

  it("formats an honest terminal response when QA retries are exhausted", () => {
    const message = formatQaGateFailureStop("behavioral_verify: FAIL — controls moved backwards");
    expect(message).toContain(`Verification still failing after ${MAX_QA_GATE_NUDGES} attempts`);
    expect(formatQaGateFailureStop("x", MAX_QA_GATE_ABSOLUTE)).toContain(
      `Verification still failing after ${MAX_QA_GATE_ABSOLUTE} attempts`
    );
    expect(message).toContain("not a verified completion");
    expect(message).toContain("controls moved backwards");
  });

  it("does not leak repair packets or AUTO VERIFY JSON into the user stop message", () => {
    const details = [
      "[AUTO VERIFY — final] Mokun ran verification in-process (no tool call needed).",
      "workspace_consistency_check: FAIL — 1 error(s), 0 warning(s).",
      "- `Distance` is used but not imported or declared in this module (js/ui.js)",
      "[REPAIR PACKET — FOLLOW EXACTLY]",
      JSON.stringify({
        version: 1,
        status: "repair_required",
        failures: [
          {
            id: "repair-1",
            check: "workspace_consistency_check",
            failure: "1 error(s)",
            observed: ["`Distance` is used but not imported"],
            required_next_action: "Read js/ui.js and fix",
            forbidden_actions: ["claim completion"]
          }
        ]
      })
    ].join("\n");
    const message = formatQaGateFailureStop(details);
    expect(message).not.toContain("REPAIR PACKET");
    expect(message).not.toContain("repair_required");
    expect(message).not.toContain("required_next_action");
    expect(message).not.toContain("forbidden_actions");
    expect(message).not.toContain("AUTO VERIFY");
    expect(message).toMatch(/consistency_check|Distance|FAIL/i);
  });

  it("isBrowserQaToolName recognizes browser-like tools", () => {
    expect(isBrowserQaToolName("browser_navigate")).toBe(true);
    expect(isBrowserQaToolName("workspace_read")).toBe(false);
  });

  it("MAX_QA_GATE_NUDGES bounds nudge turns", () => {
    expect(MAX_QA_GATE_NUDGES).toBeGreaterThan(0);
    expect(MAX_QA_GATE_NUDGES).toBeLessThanOrEqual(5);
  });

  it("MAX_QA_GATE_ABSOLUTE bounds progress-reset loops", async () => {
    expect(MAX_QA_GATE_ABSOLUTE).toBeGreaterThan(MAX_QA_GATE_NUDGES);
    expect(MAX_QA_GATE_ABSOLUTE).toBeLessThanOrEqual(8);
  });

  it("open work gets one stalled reminder for every act class, then is delivered with a note", () => {
    expect(OPEN_WORK_STALLED_LIMIT).toBe(1);
  });
});

describe("summarizeQaFailureForUser cuts", () => {
  it.each([
    ["Latin", "a bien "],
    ["Han", "验证失败的详细说明"],
    ["emoji", "👩‍👩‍👧 "]
  ])("never splits a character of %s text at the budget", (_script, unit) => {
    const summary = summarizeQaFailureForUser(`note\n${unit.repeat(400)}`);
    expect(summary.length).toBeLessThanOrEqual(320);
    expect(summary).not.toMatch(
      /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/
    );
    expect(summary.endsWith("\u200D")).toBe(false);
  });
});
