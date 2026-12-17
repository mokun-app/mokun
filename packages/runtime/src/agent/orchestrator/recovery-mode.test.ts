import { describe, expect, it } from "vitest";

import { existingFileRewriteLane } from "../edit-guidance.js";
import { buildDiscoveryCraftRecoveryMode } from "./discovery-craft-policy.js";
import {
  buildDeliverableFidelityRecoveryMode,
  buildExploreRecoveryMode,
  buildFailureRecoveryMode,
  buildGreenfieldBootstrapRecoveryMode,
  buildPrecisionEditRecoveryMode,
  buildOpenWorkRecoveryMode,
  buildRecoveryModeMessage,
  buildTextOnlyPlanRecoveryMode,
  buildModifiedReadRecoveryMode,
  buildToolCycleRecoveryMode,
  browseStallWriteMode,
  verificationBlockedStands,
  buildVerificationBlockedRecoveryMode,
  buildMatchMissStreakRecoveryMode,
  resolveModifiedReadAgainstVerification,
  NEXT_ACTION_IMPERATIVES,
  renderSteerTraceFromMode,
  renderSteerTraceFromRemedy,
  shouldClearRecoveryOnSuccessfulWrite
} from "./recovery-mode.js";

describe("recovery-mode finalize builders", () => {
  it("builds open-work recovery with continue action", () => {
    const mode = buildOpenWorkRecoveryMode(["finish parser", "wire tests"]);
    expect(mode.kind).toBe("open_work");
    expect(mode.requiredNextAction).toBe("continue_open_work");
    expect(mode.subjectPaths).toEqual(["finish parser", "wire tests"]);
    expect(buildRecoveryModeMessage(mode, { steering: "verbose" })).toContain(
      "claiming completion before the feature work is done"
    );
  });

  it("offers truthful reconciliation or implementation when the active checks pass", () => {
    const mode = buildOpenWorkRecoveryMode(["Slice: engine", "Slice: polish"], {
      reconciliationAvailable: true
    });
    expect(mode.requiredNextAction).toBe("continue_open_work");
    expect(mode.allowedToolFamilies).toEqual(["task tracking", "workspace write"]);
    expect(mode.suggestedTools).toEqual(["workplan"]);
    expect(mode.exitCondition).toContain("truthfully reconciled/replanned");
    expect(mode.exitCondition).not.toContain("completed via a workspace write");
  });

  it("tells the model to run the missing check, not to write, when the slice lacks one", () => {
    const mode = buildOpenWorkRecoveryMode(["Active slice incomplete (build): no passing check"], {
      missingChecks: ["workspace_verify_project"]
    });
    expect(mode.summary).toContain("no passing workspace_verify_project");
    expect(mode.exitCondition).toContain("workspace_verify_project passes");
    expect(mode.exitCondition).not.toContain("completed via a workspace write");
    expect(mode.suggestedTools).toEqual(["workspace_verify_project"]);
    expect(mode.allowedToolFamilies).toContain("targeted verification");
  });

  it("hands an open verify todo to Mokun's own check instead of asking for writes", () => {
    const mode = buildOpenWorkRecoveryMode(["Python verify"], { verifyTodosOpen: true });
    expect(mode.kind).toBe("open_work");
    expect(mode.summary).toContain("Verify todos are still open");
    expect(mode.exitCondition).toContain("Mokun runs the checks at the next milestone");
    expect(mode.subjectPaths).toEqual(["Python verify"]);
    const rendered = buildRecoveryModeMessage(mode, { steering: "verbose" });
    expect(rendered).not.toContain("[OPEN WORK]");
    expect(rendered).toContain("Required next action: continue the previously open work.");
  });

  it("builds deliverable fidelity recovery with subjects", () => {
    const mode = buildDeliverableFidelityRecoveryMode(["artifact.html", "report.md"]);
    expect(mode.kind).toBe("deliverable_fidelity");
    expect(mode.subjectPaths).toEqual(["artifact.html", "report.md"]);
    expect(buildRecoveryModeMessage(mode, { steering: "verbose" })).toContain(
      "Required next action: retry the deliverable-producing tool."
    );
  });

  it("builds verification-blocked recovery with repair guidance", () => {
    const mode = buildVerificationBlockedRecoveryMode("Verification still found failures.");
    expect(mode.kind).toBe("verification_blocked");
    expect(mode.requiredNextAction).toBe("fix_verification_failures");
    expect(mode.evidenceScope).toBe("failing verification checks");
    expect(buildRecoveryModeMessage(mode, { steering: "verbose" })).toContain(
      "claiming verified completion while checks still fail"
    );
  });

  it("offers the user ask as the exit for a blocker only the user can resolve", () => {
    const mode = buildVerificationBlockedRecoveryMode("login check failed: no API key");
    expect(mode.exitCondition).toContain("request_user_input");
    expect(buildRecoveryModeMessage(mode, { steering: "verbose" })).toContain("request_user_input");
  });

  it("attaches evidenceScope on path-grounded builders (Workstream B)", () => {
    expect(buildDeliverableFidelityRecoveryMode(["a.html"]).evidenceScope).toBeTruthy();
    expect(buildOpenWorkRecoveryMode(["todo"]).evidenceScope).toBeTruthy();
    expect(buildExploreRecoveryMode(4).evidenceScope).toBe("consecutive explore-only turns");
  });

  it("builds text-only plan and failure recovery modes", () => {
    expect(buildTextOnlyPlanRecoveryMode("Planned work without tools.").kind).toBe(
      "text_only_plan"
    );
    expect(buildFailureRecoveryMode("Repeated failures.").kind).toBe("failure_recovery");
  });

  it("does not clear high-rung discovery recovery on a successful write", () => {
    const craft = buildDiscoveryCraftRecoveryMode("retry budget");
    expect(craft.requiredNextAction).toBe("use_high_rung_discovery");
    expect(shouldClearRecoveryOnSuccessfulWrite(craft)).toBe(false);
    expect(shouldClearRecoveryOnSuccessfulWrite(buildExploreRecoveryMode(4))).toBe(true);
    expect(shouldClearRecoveryOnSuccessfulWrite(buildExploreRecoveryMode(4))).toBe(true);
    expect(shouldClearRecoveryOnSuccessfulWrite(null)).toBe(false);
  });

  it("clears a path-bound repair only when the write hits its subject", () => {
    const mode = buildPrecisionEditRecoveryMode("src/a.ts", "replace");
    expect(shouldClearRecoveryOnSuccessfulWrite(mode, ["src/b.ts"])).toBe(false);
    expect(shouldClearRecoveryOnSuccessfulWrite(mode, ["./src\\a.ts"])).toBe(true);
    expect(shouldClearRecoveryOnSuccessfulWrite(buildExploreRecoveryMode(4), ["src/b.ts"])).toBe(
      true
    );
  });

  it("keeps greenfield bootstrap recovery until the bootstrap tool succeeds", () => {
    const mode = buildGreenfieldBootstrapRecoveryMode();
    // The harness never names a stack — no user-text-derived subject.
    expect(mode.subjectPaths).toBeUndefined();
    expect(mode.kind).toBe("greenfield_bootstrap");
    expect(mode.requiredNextAction).toBe("execute_required_tool");
    expect(mode.suggestedTools).toContain("workspace_bootstrap_stack");
    expect(shouldClearRecoveryOnSuccessfulWrite(mode)).toBe(false);
    expect(buildRecoveryModeMessage(mode, { steering: "verbose" })).toContain(
      "[RECOVERY MODE: greenfield_bootstrap]"
    );
  });

  it("does not clear completion/evidence recoveries on an arbitrary write", () => {
    expect(shouldClearRecoveryOnSuccessfulWrite(buildOpenWorkRecoveryMode(["finish parser"]))).toBe(
      false
    );
    expect(
      shouldClearRecoveryOnSuccessfulWrite(buildDeliverableFidelityRecoveryMode(["report.docx"]))
    ).toBe(false);
    expect(
      shouldClearRecoveryOnSuccessfulWrite(
        buildVerificationBlockedRecoveryMode("typecheck still fails")
      )
    ).toBe(false);
  });
});

describe("explore recovery follows the run goal", () => {
  it("keeps write-first exits for change runs", () => {
    expect(buildExploreRecoveryMode(6).requiredNextAction).toBe("write_known_path");
  });

  it("demands the answer on investigation runs", () => {
    const explore = buildExploreRecoveryMode(12, "investigate");
    expect(explore.requiredNextAction).toBe("answer_from_reasoning");
    expect(explore.allowedToolFamilies).toEqual(["final answer"]);
    expect(explore.forbiddenPatterns?.join(" ")).toContain("editing files");
  });
});

describe("modified-read recovery", () => {
  it("exits on a repair edit and does not offer shell", () => {
    const mode = buildModifiedReadRecoveryMode(["index.html"], "replace");
    expect(mode.requiredNextAction).toBe("repair_current_file");
    expect(mode.exitCondition).not.toMatch(/move on|verified/i);
    expect(mode.suggestedTools).not.toContain("shell_exec");
    expect(mode.allowedToolFamilies).toEqual(["repair edit"]);
    expect(mode.suggestedTools).toContain("workspace_replace");
  });

  it("keeps verification_blocked when the failing check covers the re-read path", () => {
    const open = buildVerificationBlockedRecoveryMode("node --check failed", {
      subjectPaths: ["index.html"]
    });
    const resolved = resolveModifiedReadAgainstVerification({
      active: open,
      paths: ["index.html"],
      format: "replace"
    });
    expect(resolved.arm).toBe(false);
    expect(resolved.mode).toBe(open);

    const otherFile = resolveModifiedReadAgainstVerification({
      active: open,
      paths: ["other.ts"],
      format: "replace"
    });
    expect(otherFile.arm).toBe(true);
    expect(otherFile.mode.kind).toBe("modified_read");
  });
});

describe("recovery contracts agree with themselves", () => {
  it("exhausted change browse with no grant exits on a write", () => {
    const mode = buildExploreRecoveryMode(6, "change");
    expect(mode.requiredNextAction).toBe("write_known_path");
    expect(mode.exitCondition).not.toMatch(/or deliver|verification/i);
    expect(mode.suggestedTools).toEqual([
      "workspace_create",
      "workspace_replace",
      "workspace_append"
    ]);
  });

  it("an exhausted browse never grants another locate round", () => {
    for (const goal of ["change", "investigate"] as const) {
      const mode = buildExploreRecoveryMode(6, goal);
      expect(mode.requiredNextAction).not.toBe("use_high_rung_discovery");
      expect(mode.suggestedTools ?? []).not.toContain("search_project_knowledge");
    }
  });

  it("an unfinishable tool cycle does not exit on a final answer", () => {
    const mode = buildToolCycleRecoveryMode("same shell", ["shell_exec"], false);
    expect(mode.requiredNextAction).toBe("write_known_path");
    expect(mode.exitCondition).not.toMatch(/final answer/i);
  });

  it("a browse stall rewritten as a write does not keep locate tools", () => {
    const locate = buildDiscoveryCraftRecoveryMode("src/x.ts", ["codegraph_explore"]);
    const write = browseStallWriteMode(locate);
    expect(write.requiredNextAction).toBe("write_known_path");
    expect(write.exitCondition).not.toMatch(/high-rung|locate/i);
    expect(write.suggestedTools).not.toContain("codegraph_explore");
  });

  it("verification_blocked is not replaced by Done or locate", () => {
    const open = buildVerificationBlockedRecoveryMode("check failed", {
      subjectPaths: ["index.html"]
    });
    expect(verificationBlockedStands(open, buildExploreRecoveryMode(4, "change"))).toBe(true);
    expect(
      verificationBlockedStands(open, {
        ...open,
        kind: "explore_exhausted",
        requiredNextAction: "finish_with_done",
        exitCondition: "done"
      })
    ).toBe(true);
    expect(
      verificationBlockedStands(open, buildModifiedReadRecoveryMode(["other.ts"], "replace"))
    ).toBe(true);
  });
});

describe("steer projection (N2)", () => {
  it("says the call ran and never uses block voice", () => {
    const mode = buildPrecisionEditRecoveryMode("index.html", "replace");
    const trace = renderSteerTraceFromMode(mode, "workspace_replace");
    expect(trace.startsWith("[STEER] This call ran.")).toBe(true);
    expect(trace).toContain(NEXT_ACTION_IMPERATIVES[mode.requiredNextAction]);
    expect(trace).toContain(`Exit condition: ${mode.exitCondition}`);
    expect(trace.toLowerCase()).not.toMatch(/\b(?:disabled|refusing|blocked)\b/);
    expect(trace).not.toContain("[BLOCKED:");
  });

  it("falls back to a remedy description, never the block paragraph", () => {
    const trace = renderSteerTraceFromRemedy(
      "use symbol edit or rewrite via workspace_create + workspace_append"
    );
    expect(trace).toBe(
      "[STEER] This call ran. From here: use symbol edit or rewrite via workspace_create + workspace_append."
    );
    expect(trace).not.toContain("[BLOCKED:");
  });

  it("match_miss on HTML names the in-place replace lane, not symbol edit or create+append (C1)", () => {
    const html = buildMatchMissStreakRecoveryMode("firma.html");
    expect(html.requiredNextAction).toBe("rewrite_existing_file");
    expect(html.suggestedTools).toEqual(["workspace_read", "workspace_replace"]);
    expect(html.exitCondition).toContain(existingFileRewriteLane("replace"));
    expect(NEXT_ACTION_IMPERATIVES.rewrite_existing_file).toContain("in place");
    expect(NEXT_ACTION_IMPERATIVES.rewrite_existing_file).not.toContain("workspace_append");

    const precision = buildPrecisionEditRecoveryMode("firma.html", "replace");
    expect(precision.requiredNextAction).not.toBe("use_symbol_edit");
    expect(precision.suggestedTools).not.toContain("workspace_replace_symbol");
  });
});
