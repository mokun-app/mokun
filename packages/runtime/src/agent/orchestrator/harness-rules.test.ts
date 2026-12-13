/**
 * The five rules from the Agent-Loop Enablement-Audit (§13), as enforcement —
 * plus Rule 6 (D15, one voice), which is not from the audit but from the
 * enablement-ratchet deadlock work: a per-call `[BLOCKED]` trace is two
 * projections of one RecoveryMode and must not carry a second imperative.
 *
 * They live in `docs/Harness-Intentional-Exceptions.md` as prose. Prose does not
 * stop the next change from re-introducing the defect it describes — every one
 * of these rules was paid for by a real bug, and four of the five were violated
 * in more than one place at once. What can be mechanically checked is checked
 * here; where a rule is only partly mechanizable, the test says so rather than
 * pretending to cover it.
 */
import { describe, expect, it } from "vitest";

import * as recoveryModes from "./recovery-mode.js";
import {
  buildDiscoveryCraftRecoveryMode,
  isEffectiveHighRungDiscoveryCall,
  requiresHighRungDiscovery
} from "./discovery-craft-policy.js";
import { buildStreamWritePathRecoveryMode } from "./stream-write-path-policy.js";
import { sanitizeProviderMessageSequence } from "./history-message-sanitizer.js";
import { isHarnessStopText } from "../harness-stop.js";
import { formatQaGateFailureStop } from "../qa-gate.js";
import { LoopTurnContext } from "./loop-turn-context.js";
import type {
  ProviderMessage,
  ProviderToolCall
} from "../../provider/openai-compatible-gateway.js";
import type { RecoveryModeState } from "./recovery-mode.js";
import {
  buildBackgroundWaitRecoveryMode,
  buildExploreRecoveryMode,
  buildGreenfieldBootstrapRecoveryMode,
  buildModifiedReadRecoveryMode,
  buildOpenWorkRecoveryMode,
  buildRecoveryModeMessage,
  buildWriteRecoveryMode,
  familyOfNextAction,
  NEXT_ACTION_IMPERATIVES,
  refusalFromMode,
  renderSteerTraceFromMode
} from "./recovery-mode.js";
import { renderBlockedRefusal } from "../steering-render.js";
import { applyPolicySteerSuffix } from "./phases/execute-tools-record-results.js";
import { classifyToolResultOutcome } from "../tool-result-outcome.js";
import { isCatalogEvidenceScope } from "./recovery-evidence-scope.js";

const REGISTRY = [
  "search_project_knowledge",
  "workspace_search_structural",
  "workspace_read_symbol",
  "workspace_find_references",
  "workspace_search",
  "workspace_read"
];

/** Plausible, craft-valid call for any locate tool a mode may advertise. */
function exemplarCall(name: string): ProviderToolCall {
  const args =
    name === "workspace_search_structural"
      ? { pattern: "function $NAME($$$)" }
      : name === "workspace_search"
        ? { query: "threshold" }
        : { path: "src/a.ts", symbol: "clamp", query: "where is the threshold" };
  return {
    id: `ex-${name}`,
    type: "function",
    function: { name, arguments: JSON.stringify(args) }
  };
}

/**
 * Every `build*RecoveryMode` in the repo, called with plausible arguments.
 * Enumerated from the module exports so a NEW builder is covered the day it is
 * added — that is the point of the rule.
 */
function allRecoveryModes(): Array<{ name: string; mode: RecoveryModeState }> {
  const built: Array<{ name: string; mode: RecoveryModeState }> = [
    {
      name: "buildDiscoveryCraftRecoveryMode",
      mode: buildDiscoveryCraftRecoveryMode("src/x.ts", REGISTRY)
    },
    { name: "buildStreamWritePathRecoveryMode", mode: buildStreamWritePathRecoveryMode() }
  ];

  const sampleArgs: Record<string, unknown[]> = {
    buildExploreRecoveryMode: [6, "coder"],
    buildModifiedReadRecoveryMode: [["src/a.ts"], "replace"],
    buildPrecisionEditRecoveryMode: ["src/a.ts", "replace"],
    buildMatchMissStreakRecoveryMode: ["src/a.ts", { hasSuggestedOldString: true }],
    buildWriteRecoveryMode: ["src/a.ts"],
    buildTextOnlyPlanRecoveryMode: ["you planned without acting"],
    buildChatContinuationRecoveryMode: [],
    buildFailureRecoveryMode: ["edits are not converging"],
    buildTaskBudgetRecoveryMode: ["budget spent"],
    buildProviderRetryRecoveryMode: ["provider retry"],
    buildTransportRetryRecoveryMode: ["stream dropped"],
    buildWriteChurnRecoveryMode: [
      "an earlier edit was undone",
      ["src/app.ts"],
      "writes since the last passing verification"
    ],
    buildToolCycleRecoveryMode: ["router diagnosis", ["workspace_read"], true],
    buildNoMutateToolCycleRecoveryMode: ["read-only research stall", ["web_fetch", "web_search"]],
    buildStreamRetryRecoveryMode: ["stream cut"],
    buildOpenWorkRecoveryMode: [["finish the HUD"]],
    buildDeliverableFidelityRecoveryMode: [["report.docx"]],
    buildVerificationBlockedRecoveryMode: ["checks still failing"],
    buildGreenfieldBootstrapRecoveryMode: [],
    buildBackgroundWaitRecoveryMode: [
      [{ id: "shell_1", command: "npm view sharp", status: "running" }]
    ],
    buildPendingBackgroundWorkRecoveryMode: [
      [{ id: "shell_2", command: "npm test", status: "running" }]
    ]
  };

  for (const [name, args] of Object.entries(sampleArgs)) {
    const fn = (recoveryModes as Record<string, unknown>)[name];
    if (typeof fn !== "function") continue;
    const mode = (fn as (...a: unknown[]) => RecoveryModeState)(...args);
    if (mode && typeof mode === "object" && "requiredNextAction" in mode) {
      built.push({ name, mode });
    }
  }
  return built;
}

describe("Rule 1 — an advertised exit must satisfy the gate that enforces it", () => {
  it("covers every build*RecoveryMode the module exports", () => {
    const exported = Object.keys(recoveryModes).filter(
      (k) => k.startsWith("build") && k.endsWith("RecoveryMode")
    );
    const covered = new Set(allRecoveryModes().map((m) => m.name));
    const missing = exported.filter((name) => !covered.has(name));
    expect(
      missing,
      `new recovery-mode builders must be added to this test's sampleArgs: ${missing.join(", ")}`
    ).toEqual([]);
  });

  it("no mode that enforces high-rung discovery advertises a tool the gate rejects", () => {
    for (const { name, mode } of allRecoveryModes()) {
      if (!requiresHighRungDiscovery(mode)) continue;
      expect(
        mode.suggestedTools?.length ?? 0,
        `${name} enforces high-rung but suggests nothing`
      ).toBeGreaterThan(0);
      for (const tool of mode.suggestedTools ?? []) {
        expect(
          isEffectiveHighRungDiscoveryCall(exemplarCall(tool), { registryToolNames: REGISTRY }),
          `${name} advertises \`${tool}\`, which its own gate rejects`
        ).toBe(true);
      }
    }
  });

  it("no mode advertises a tool that is not registered", () => {
    for (const { name, mode } of allRecoveryModes()) {
      if (!requiresHighRungDiscovery(mode)) continue;
      for (const tool of mode.suggestedTools ?? []) {
        expect(REGISTRY, `${name} advertises unregistered \`${tool}\``).toContain(tool);
      }
    }
  });

  it("every recovery mode sets a catalog evidenceScope (Workstream B)", () => {
    for (const { name, mode } of allRecoveryModes()) {
      expect(
        isCatalogEvidenceScope(mode.evidenceScope),
        `${name} evidenceScope must be a RECOVERY_EVIDENCE_SCOPE catalog value, got ${JSON.stringify(mode.evidenceScope)}`
      ).toBe(true);
    }
  });
});

describe("Rule 2 — a rejected turn must leave the model a tool message", () => {
  const assistantWithCalls = (ids: string[]): ProviderMessage => ({
    role: "assistant",
    tool_calls: ids.map((id) => ({
      id,
      type: "function" as const,
      function: { name: "workspace_read", arguments: '{"path":"a.ts"}' }
    }))
  });

  it("an unanswered tool-calls turn is erased by the sanitizer", () => {
    const sanitized = sanitizeProviderMessageSequence([
      { role: "user", content: "go" },
      assistantWithCalls(["c1"])
    ]);
    expect(sanitized.some((m) => m.role === "assistant" && m.tool_calls?.length)).toBe(false);
  });

  it("answering every call keeps the turn — including partial batches", () => {
    const sanitized = sanitizeProviderMessageSequence([
      { role: "user", content: "go" },
      assistantWithCalls(["c1", "c2"]),
      { role: "tool", tool_call_id: "c1", content: '{"ok":true}' },
      { role: "tool", tool_call_id: "c2", content: "[NOT RUN: rejected by a guard]" }
    ]);
    expect(sanitized.filter((m) => m.role === "tool").map((m) => m.tool_call_id)).toEqual([
      "c1",
      "c2"
    ]);
  });
});

describe("Rule 3 — a gate that names a tool must check it is on the surface", () => {
  it("the open-work reminder for a verify todo names no verifier tool", () => {
    // The todo-completion gate that used to demand `workspace_verify_project`
    // is gone; the one remaining verify-todo voice must stay valid on every
    // surface, so it names the harness, never a tool.
    const msg = buildRecoveryModeMessage(
      buildOpenWorkRecoveryMode(["Verify the build"], { verifyTodosOpen: true }),
      { steering: "verbose" }
    );
    expect(msg).toContain("Mokun runs the checks");
    expect(msg).not.toMatch(/\bworkspace_verify_project\b|\bshell_exec\b/);
  });
});

describe("Rule 4 — a harness stop adds to the answer, it never replaces it", () => {
  it("stop detection survives the answer being in front of it", () => {
    const answer = "Built the arena, wired the HUD, documented the controls.";
    const combined = `${answer}\n\n---\n\n${formatQaGateFailureStop("typecheck: FAIL")}`;
    // Both halves must be recoverable: the user reads the work, the store still
    // recognises the stop and leaves the todos open.
    expect(combined).toContain(answer);
    expect(isHarnessStopText(combined)).toBe(true);
  });

  it("a stop predicate anchored to the start would break this rule", () => {
    const stop = formatQaGateFailureStop("typecheck: FAIL");
    const combined = `some answer\n\n---\n\n${stop}`;
    // Guards the regression directly: /^Mokun stopped/ would return false here.
    expect(/^Mokun stopped/.test(combined)).toBe(false);
    expect(isHarnessStopText(combined)).toBe(true);
  });
});

describe("Rule 6 — one voice: per-call traces are projections of the mode (D15)", () => {
  const budgetCells: Array<{ name: string; mode: RecoveryModeState }> = [
    {
      name: "explore change with no locate grant",
      mode: buildExploreRecoveryMode(6)
    },
    {
      name: "greenfield pre-bootstrap",
      mode: (
        recoveryModes as { buildGreenfieldBootstrapRecoveryMode?: () => RecoveryModeState }
      ).buildGreenfieldBootstrapRecoveryMode?.()
    }
  ].filter((c): c is { name: string; mode: RecoveryModeState } => Boolean(c.mode));

  it("every budget-guard cell renders a trace that embeds the mode's own imperative", () => {
    expect(budgetCells.length).toBeGreaterThan(0);
    for (const { name, mode } of budgetCells) {
      const trace = renderBlockedRefusal(refusalFromMode(mode));
      expect(trace.startsWith("[BLOCKED:")).toBe(true);
      expect(
        trace,
        `${name}: trace must embed the imperative for ${mode.requiredNextAction}`
      ).toContain(NEXT_ACTION_IMPERATIVES[mode.requiredNextAction]);
    }
  });

  it("write-lane cells (write_known_path / execute_required_tool) never invite verify or Done", () => {
    const writeLane = budgetCells.filter(
      (c) =>
        c.mode.requiredNextAction === "write_known_path" ||
        c.mode.requiredNextAction === "execute_required_tool"
    );
    expect(
      writeLane.length,
      "expected the explore change-lane cell plus greenfield"
    ).toBeGreaterThan(0);
    for (const { name, mode } of writeLane) {
      const trace = renderBlockedRefusal(refusalFromMode(mode)).toLowerCase();
      for (const conflict of [
        "workspace_web_smoke",
        "workspace_browser_verify",
        "final done summary",
        "done summary"
      ]) {
        expect(trace, `${name}: write-lane trace invites \`${conflict}\``).not.toContain(conflict);
      }
    }
  });

  it("greenfield pre-bootstrap trace names the bootstrap exit", () => {
    const greenfield = budgetCells.find((c) => c.name === "greenfield pre-bootstrap");
    expect(greenfield).toBeDefined();
    const trace = renderBlockedRefusal(refusalFromMode(greenfield!.mode));
    expect(trace).toContain("workspace_bootstrap_stack");
  });

  it("budget cells never suggest a tool loader (invariant 6)", () => {
    for (const { name, mode } of budgetCells) {
      expect(mode.suggestedTools?.join(" ") ?? "", name).not.toContain("enable_tool_group");
    }
  });
});

describe("Rule 6b — every pre-guard mode producer holds a locked contract and projects its trace (D15)", () => {
  const preGuardProducers: Array<{
    step: string;
    buildMode: () => RecoveryModeState;
    expectedAction: string;
  }> = [
    {
      step: "modifiedReadLoopStep (change)",
      buildMode: () => buildModifiedReadRecoveryMode(["src/a.ts"], "replace"),
      expectedAction: "repair_current_file"
    },
    {
      step: "anchorRecoveryStep (write)",
      buildMode: () => buildWriteRecoveryMode("src/a.ts"),
      expectedAction: "complete_write_recovery"
    },
    {
      step: "discoveryCraftStep",
      buildMode: () => buildDiscoveryCraftRecoveryMode("src/a.ts", REGISTRY),
      expectedAction: "use_high_rung_discovery"
    },
    {
      step: "exploreBudgetStep (change)",
      buildMode: () => buildExploreRecoveryMode(6),
      expectedAction: "write_known_path"
    },
    {
      step: "greenfieldBucket (pre-bootstrap)",
      buildMode: () => buildGreenfieldBootstrapRecoveryMode(),
      expectedAction: "execute_required_tool"
    },
    {
      step: "backgroundWaitEscalation",
      buildMode: () =>
        buildBackgroundWaitRecoveryMode([
          { id: "shell_1", command: "npm view", status: "running" }
        ]),
      expectedAction: "wait_on_background_task"
    }
  ];

  it("each step's served mode is locked to the contract the guard enforces", () => {
    for (const { step, buildMode, expectedAction } of preGuardProducers) {
      const mode = buildMode();
      expect(mode.requiredNextAction, `${step} drifted from its enforced contract`).toBe(
        expectedAction
      );
    }
  });

  it("each step projects its per-call trace from the SAME mode (imperative + exit + subjects)", () => {
    for (const { step, buildMode } of preGuardProducers) {
      const mode = buildMode();
      const trace = renderBlockedRefusal(refusalFromMode(mode));
      expect(trace.startsWith("[BLOCKED: "), `${step}`).toBe(true);
      expect(trace, `${step}: trace must embed the mode imperative`).toContain(
        NEXT_ACTION_IMPERATIVES[mode.requiredNextAction]
      );
      expect(trace, `${step}: trace must embed the mode exitCondition`).toContain(
        mode.exitCondition
      );
      if (mode.subjectPaths && mode.subjectPaths.length > 0) {
        expect(trace, `${step}: trace must carry the mode's subject paths`).toContain(
          mode.subjectPaths[0]!
        );
      }
    }
  });
});

describe("Rule 6c — one dominant general lane per turn; lanes are owned (D15)", () => {
  const GENERAL_LANES: ReadonlySet<string> = new Set(["write", "verify", "done", "bootstrap"]);

  it("general lanes are uniquely owned and each producer resolves to its declared lane", () => {
    const laneOwners = new Map<string, string>();
    const rows = [
      {
        step: "exploreBudgetStep (change)",
        lane: "write",
        buildMode: () => buildExploreRecoveryMode(6)
      },
      {
        step: "greenfieldBucket",
        lane: "bootstrap",
        buildMode: () => buildGreenfieldBootstrapRecoveryMode()
      }
    ];
    for (const { step, lane, buildMode } of rows) {
      expect(GENERAL_LANES.has(lane), `${step} declared unknown lane ${lane}`).toBe(true);
      const mode = buildMode();
      const family = familyOfNextAction(mode.requiredNextAction);
      expect(family, `${step}: declared ${lane} but resolves to ${family}`).toBe(lane);
      // A general lane may have several owners (write) but they must agree on
      // the same action; verify/done/bootstrap must have exactly one owner so
      // the turn's dominant mode is unambiguous.
      const prior = laneOwners.get(lane);
      if (prior) {
        expect(lane, `lane ${lane} owned by both ${prior} and ${step}`).toBe("write");
      } else {
        laneOwners.set(lane, step);
      }
    }
  });

  it("subject-scoped producers resolve to repair/locate/write lanes and never a terminal lane", () => {
    const rows = [
      {
        step: "discoveryCraftStep",
        lane: "locate",
        mode: buildDiscoveryCraftRecoveryMode("src/a.ts", REGISTRY)
      },
      { step: "anchorRecoveryStep", lane: "repair", mode: buildWriteRecoveryMode("src/a.ts") },
      {
        step: "modifiedReadLoopStep",
        lane: "repair",
        mode: buildModifiedReadRecoveryMode(["src/a.ts"], "replace")
      }
    ];
    for (const { step, lane, mode } of rows) {
      expect(familyOfNextAction(mode.requiredNextAction), `${step}: expected lane ${lane}`).toBe(
        lane
      );
      expect(mode.requiredNextAction).not.toBe("finish_with_done");
      expect(mode.requiredNextAction).not.toBe("execute_required_tool");
    }
    // Path-scoped guards explicitly carry their subject so the trace names the
    // file; the pattern-scoped craft guard names its exit tools instead.
    for (const { step, mode } of [rows[1]!, rows[2]!]) {
      expect(mode.subjectPaths?.length ?? 0, `${step} must be path-scoped`).toBeGreaterThan(0);
    }
    expect(
      rows[0]!.mode.suggestedTools?.length ?? 0,
      "discoveryCraftStep must name its high-rung exit tools"
    ).toBeGreaterThan(0);
  });
});

describe("Rule 5 — whoever removes context resets the counters that punish re-reading", () => {
  const COUNTERS_THE_AUDIT_NAMES = {
    exploreOnlyTurns: (ctx: LoopTurnContext) => ctx.explore.turns,
    modifiedPathReadCounts: (ctx: LoopTurnContext) => ctx.modifiedPathReadCounts
  };

  it("clears every counter the audit names", () => {
    const ctx = new LoopTurnContext();
    ctx.explore.setTurns(7);
    ctx.modifiedPathReadCounts.set("src/a.ts", 4);

    ctx.noteContextRemoved();

    for (const [counter, read] of Object.entries(COUNTERS_THE_AUDIT_NAMES)) {
      const value = read(ctx);
      const cleared = typeof value === "number" ? value === 0 : value.size === 0;
      expect(cleared, `${counter} survived a context removal — re-reading is still punished`).toBe(
        true
      );
    }
  });
});

describe("N2 — steer is not a block (audit invariants 4–5)", () => {
  it("a steer suffix on a success envelope adds no block voice", () => {
    const body = JSON.stringify({ success: true, path: "index.html", additions: 41 });
    const steered = applyPolicySteerSuffix(
      body,
      ["[STEER] This call ran. From here: Next: repair the file that failed."],
      "workspace_replace"
    );
    expect(classifyToolResultOutcome(body).status).toBe("success");
    expect(steered).not.toContain("[BLOCKED:");
  });

  it("steer traces never carry block voice", () => {
    for (const { name, mode } of allRecoveryModes()) {
      const trace = renderSteerTraceFromMode(mode, "workspace_replace");
      expect(trace, name).not.toContain("[BLOCKED:");
      expect(trace.toLowerCase(), name).not.toMatch(/\b(?:disabled|refusing|blocked)\b/);
      expect(
        applyPolicySteerSuffix('{"success":true}', [trace], "workspace_replace")
      ).not.toContain("[BLOCKED:");
    }
  });

  it("file-kind gating: HTML/CSS modes never select the symbol lane (C1)", () => {
    const html = recoveryModes.buildMatchMissStreakRecoveryMode("firma.html");
    expect(html.requiredNextAction).not.toBe("use_symbol_edit");
    expect(html.suggestedTools?.join(" ") ?? "").not.toContain("workspace_replace_symbol");
    const css = recoveryModes.buildMatchMissStreakRecoveryMode("css/style.css");
    expect(css.requiredNextAction).not.toBe("use_symbol_edit");
    expect(css.suggestedTools?.join(" ") ?? "").not.toContain("workspace_replace_symbol");
  });
});
