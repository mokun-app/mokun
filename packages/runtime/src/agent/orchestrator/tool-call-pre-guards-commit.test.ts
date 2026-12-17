/**
 * Spine rule 4 — steering reflects survivors. A steer-only (fail-open) guard
 * stages its arming, controls and advisories as a spine `commit`; a batch a
 * later guard rejected leaves none of them behind, and the explore voice spends
 * a finite recovery budget.
 */
import { describe, expect, it } from "vitest";

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import type { ServingClass, UserActClass } from "../task-harness-types.js";
import { LoopTurnContext } from "./loop-turn-context.js";
import { defaultTaskHarnessContext } from "../greenfield-task-detection.js";
import { RecoveryEngine, type RecoveryEvent } from "./recovery-engine.js";
import { buildVerificationBlockedRecoveryMode } from "./recovery-mode.js";
import { filterRegularToolCalls, type ToolGuardSink } from "./tool-call-pre-guards.js";
import {
  EXPLORE_EXHAUSTED_STEER_CEILING,
  EXPLORE_EXHAUSTED_STEER_LIMIT,
  exploreBudgetStep,
  resolveRunExploreBudgetLimit
} from "./tool-call-pre-guards-explore-budget.js";
import { modifiedReadLoopStep } from "./tool-call-pre-guards-read-loops.js";
import type { PreGuardStep } from "./tool-call-pre-guards-types.js";
import { armingStructuredControl } from "./run-control-test-support.js";

const read = (id: string, path = "src/a.ts"): ProviderToolCall => ({
  id,
  type: "function",
  function: { name: "workspace_read", arguments: JSON.stringify({ path }) }
});

function harness(servingClass: ServingClass = "local_fragile", actClass?: UserActClass) {
  const loopCtx = new LoopTurnContext({
    taskHarness: {
      ...defaultTaskHarnessContext(),
      servingClass,
      ...(actClass ? { actClass } : {})
    }
  });
  const controls: string[] = [];
  const notes: string[] = [];
  const sink: ToolGuardSink = {
    addToolMessage: () => undefined,
    addSystemMessage: (content) => notes.push(content),
    emitToolCall: () => undefined,
    emitToolResult: () => undefined,
    addSteerNote: () => undefined,
    recordTurnFailed: () => undefined,
    addStructuredControl: armingStructuredControl(loopCtx, (key, state) =>
      controls.push(`${key}:${state.kind === "recovery-mode" ? state.mode.kind : state.kind}`)
    )
  };
  const engine = new RecoveryEngine();
  const recordRecovery = (
    input: Omit<RecoveryEvent, "attempt" | "allowed" | "limit" | "scopeId">,
    limit: number
  ) => engine.attempt({ ...input, scopeId: "submit-1" }, limit);
  const run = (calls: ProviderToolCall[], steps: PreGuardStep[]) =>
    filterRegularToolCalls(
      {
        regularCalls: calls,
        spawnCallCount: 0,
        role: "main",
        loopCtx,
        preferredEditFormat: "replace",
        workspaceRoot: "/tmp/ws",
        recordRecovery,
        sink
      },
      steps
    );
  let seq = 0;
  /** Executed stagnant reads of one path until the counter stands at `turns`. */
  const warmTo = async (turns: number) => {
    while (loopCtx.explore.turns < turns) {
      await run([read(`warm${seq++}`)], [exploreBudgetStep]);
    }
    expect(loopCtx.explore.turns).toBe(turns);
    controls.length = 0;
  };
  return { loopCtx, controls, notes, run, warmTo };
}

const rejectAll: PreGuardStep = (state) => {
  for (const tc of [...state.regularCalls]) {
    state.guard(
      tc,
      { code: "test_refusal", body: "test" },
      { guardId: "path_boundary", subject: "x" }
    );
  }
};

describe("explore budget — a rejected batch has zero steering side effects", () => {
  // D4: exploration heuristics are fragile-only; capable/hosted arm nothing.
  it.each(["local_fragile"] as const)(
    "arms nothing and advises nothing for a batch a later guard rejected (%s)",
    async (servingClass) => {
      const h = harness(servingClass);
      const limit = resolveRunExploreBudgetLimit(h.loopCtx);
      await h.warmTo(limit - 1);
      const result = await h.run([read("r1")], [exploreBudgetStep, rejectAll]);
      expect(result.shouldContinueLoop).toBe(true);
      expect(h.loopCtx.explore.turns).toBe(limit - 1);
      expect(h.loopCtx.activeRecoveryMode).toBeNull();
      expect(h.controls).toEqual([]);
      // The batch that actually runs is what crosses the limit.
      await h.run([read("r2")], [exploreBudgetStep]);
      expect(h.loopCtx.activeRecoveryMode?.kind).toBe("explore_exhausted");
      expect(h.controls).toContain("recovery-mode:explore_exhausted");
    }
  );

  it("crosses the thinking-demote threshold exactly once despite a rejected attempt", async () => {
    const h = harness();
    await h.warmTo(1);
    await h.run([read("r1")], [exploreBudgetStep, rejectAll]);
    await h.run([read("r2")], [exploreBudgetStep]);
    expect(h.controls.filter((c) => c.startsWith("explore-thinking-demote"))).toHaveLength(1);
  });

  it("re-charges survivors against the PRE-batch contract, not one armed later in the batch", async () => {
    const h = harness();
    // A later step arms a verification contract while dropping one call. Had the
    // re-charge read the live mode it would treat the surviving read as that
    // contract's prescribed remedy and leave the counter untouched.
    const armsAndDrops: PreGuardStep = (state) => {
      state.options.loopCtx.armRecoveryMode(
        buildVerificationBlockedRecoveryMode("check failed", { subjectPaths: ["src/a.ts"] })
      );
      const [, second] = state.regularCalls;
      if (second)
        state.guard(
          second,
          { code: "test_refusal", body: "test" },
          { guardId: "path_boundary", subject: "x" }
        );
    };
    await h.run([read("r1"), read("r2", "src/b.ts")], [exploreBudgetStep, armsAndDrops]);
    expect(h.loopCtx.explore.turns).toBe(1);
  });
});

describe("explore exhaustion — a finite voice (P2-8)", () => {
  it("steers a stagnant stall at most EXPLORE_EXHAUSTED_STEER_LIMIT times, then accepts the turn", async () => {
    const h = harness();
    const limit = resolveRunExploreBudgetLimit(h.loopCtx);
    await h.warmTo(limit - 1);
    let steered = 0;
    for (let i = 0; i < 8; i++) {
      h.loopCtx.clearRecoveryMode();
      const before = h.controls.length;
      const result = await h.run([read(`stall${i}`)], [exploreBudgetStep]);
      // Fail-open: every exhausted batch still runs.
      expect(result.regularCalls).toHaveLength(1);
      if (h.controls.slice(before).includes("recovery-mode:explore_exhausted")) steered += 1;
    }
    expect(h.loopCtx.explore.turns).toBe(limit);
    expect(steered).toBe(EXPLORE_EXHAUSTED_STEER_LIMIT);
    expect(h.loopCtx.activeRecoveryMode).toBeNull();
  });

  it("bounds the whole submit by the ceiling across stalls on different subjects", () => {
    expect(EXPLORE_EXHAUSTED_STEER_CEILING).toBeGreaterThanOrEqual(EXPLORE_EXHAUSTED_STEER_LIMIT);
    expect(Number.isFinite(EXPLORE_EXHAUSTED_STEER_CEILING)).toBe(true);
  });
});

describe("explore limit — one helper for charge and steer (P2-9)", () => {
  it("bug reports get the investigate window for BOTH the freeze and the steer", async () => {
    const h = harness("local_fragile", "bug_report");
    const limit = resolveRunExploreBudgetLimit(h.loopCtx);
    expect(limit).toBeGreaterThan(6);
    // Past the change-run limit (5) but short of the bug-report limit.
    await h.warmTo(6);
    // The change-run limit no longer starts steering while the counter is still
    // climbing toward the bug-report limit — and the counter keeps climbing.
    expect(h.loopCtx.activeRecoveryMode).toBeNull();
    await h.run([read("r")], [exploreBudgetStep]);
    expect(h.loopCtx.explore.turns).toBe(7);
    expect(h.controls).not.toContain("recovery-mode:explore_exhausted");
  });
});

describe("read-loop steers commit only for survivors", () => {
  it("a modified-file re-read that a later guard rejected arms nothing and notes nothing", async () => {
    const h = harness();
    h.loopCtx.filesModifiedThisSession.set("src/a.ts", "edit");
    for (let i = 0; i < 6; i++) {
      await h.run([read(`m${i}`)], [modifiedReadLoopStep, rejectAll]);
    }
    expect(h.loopCtx.activeRecoveryMode).toBeNull();
    expect(h.controls).toEqual([]);
    expect(h.notes).toEqual([]);
  });
});
