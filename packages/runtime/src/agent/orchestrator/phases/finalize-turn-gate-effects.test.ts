/** The ordered effects of the fidelity, Stop hook, obligation and open-work gates, per branch. */

import { describe, expect, it } from "vitest";

import { qaBudget, RECOVERY_BUDGETS } from "../../turn/run/recovery-budgets.js";
import { runCompletionGates } from "./finalize-turn-qa-gate.js";
import { runStopHookGate, type StopHookVerdict } from "./finalize-turn-stop-hook.js";
import { runRecoveryObligationGate } from "./finalize-turn-recovery-obligations.js";
import { runStructuralYieldGate } from "./finalize-turn-open-work.js";
import {
  DRAFT,
  effectWorld,
  type EffectWorldOptions
} from "./finalize-turn-effects-test-support.js";

const CONTEXT = { activeRecoveryKind: null } as never;

describe("fidelity gate effects", () => {
  function world(options: EffectWorldOptions = {}) {
    const run = effectWorld(options);
    run.members.unresolvedPartialDeliverables.set("create_document:report.docx", {
      fidelity: { dropped: [{ what: "table 2", why: "no rows", remedy: "pass the rows" }] }
    });
    return { ...run, step: () => run.effectsOf(() => runCompletionGates(run.gate)) };
  }

  const spent = (attempt: number) => [
    "phase verifying fidelity_gate",
    `spend deliverable_fidelity ${attempt}/2`
  ];
  const control = [
    "arm deliverable_fidelity",
    "control airlock-partial-deliverable one-shot with-predicate"
  ];

  it("takes the draft back, then steers the retry", async () => {
    expect(await world().step()).toEqual([
      ...spent(1),
      "trace turn_discarded deliverable_partial",
      "draft discarded deliverable_partial (visible)",
      "output restored",
      ...control,
      "=> retry deliverable_fidelity"
    ]);
  });

  it("keeps a draft the user already watched, then steers the retry", async () => {
    expect(await world({ streaming: true }).step()).toEqual([
      ...spent(1),
      `turn_ended draft×1: ${DRAFT}`,
      "commit latch cleared",
      ...control,
      "=> retry deliverable_fidelity"
    ]);
  });

  it("takes the draft back before it stops and prints it once, under the stop", async () => {
    const run = world();
    await run.step();
    await run.step();
    const lines = await run.step();
    expect(lines.slice(0, 3)).toEqual([
      "phase verifying fidelity_gate",
      "denied deliverable_fidelity 3/2",
      "trace turn_discarded deliverable_partial"
    ]);
    expect(lines.slice(3)).toEqual([
      "draft discarded deliverable_partial (visible)",
      "output restored",
      expect.stringMatching(/^history assistant: /),
      "commit latch cleared",
      "trace verification_evidence:opt_out:harness_stop",
      "output restored",
      expect.stringMatching(/^turn_ended draft×1: .* \[unverified\]$/),
      "phase blocked fidelity_exhausted",
      "=> complete"
    ]);
  });

  it("stops with the status alone when the watched draft stays", async () => {
    const run = world();
    await run.step();
    await run.step();
    run.loopCtx.output.setAwaitingClientCommit(true);
    const lines = await run.step();
    expect(lines).toEqual([
      "phase verifying fidelity_gate",
      "denied deliverable_fidelity 3/2",
      `turn_ended draft×1: ${DRAFT}`,
      "commit latch cleared",
      expect.stringMatching(/^history assistant: /),
      "commit latch cleared",
      "trace verification_evidence:opt_out:harness_stop",
      "output restored",
      expect.stringMatching(/^turn_ended draft×0: /),
      "phase blocked fidelity_exhausted",
      "=> complete"
    ]);
  });
});

describe("Stop hook gate effects", () => {
  function world(options: EffectWorldOptions = {}, verdict?: () => Promise<StopHookVerdict>) {
    const run = effectWorld(options);
    run.members.owner.runStopHook =
      verdict ?? (async () => ({ blocked: true, reason: "the changelog is missing" }));
    const gate = () =>
      runStopHookGate({
        host: run.host,
        tctx: run.tctx,
        assistantText: DRAFT,
        discardCurrentAssistantTurn: run.gate.discardCurrentAssistantTurn
      });
    return { ...run, step: () => run.effectsOf(gate) };
  }

  const decided = (attempt: number) => [
    "policy stop_hook deny",
    `spend stop_hook ${attempt}/3`,
    "arm verification_blocked",
    "control stop-hook one-shot with-predicate"
  ];
  const notice =
    "history system: [PROJECT HOOK: Stop] The project's Stop hook did not accept completion:";

  it("steers, takes the draft back, and writes the reason behind it", async () => {
    expect(await world().step()).toEqual([
      ...decided(1),
      "trace turn_discarded stop_hook_blocked",
      "draft discarded stop_hook_blocked (visible)",
      "output restored",
      notice,
      "=> retry stop_hook"
    ]);
  });

  it("keeps a watched draft and still writes the reason behind it", async () => {
    expect(await world({ streaming: true }).step()).toEqual([
      ...decided(1),
      `turn_ended draft×1: ${DRAFT}`,
      "commit latch cleared",
      notice,
      "=> retry stop_hook"
    ]);
  });

  it("writes one reason once across retries", async () => {
    const run = world();
    await run.step();
    const lines = await run.step();
    expect(lines).not.toContain(notice);
    expect(lines).toContain("spend stop_hook 2/3");
  });

  it("stops without taking the draft back and prints it once, inside the stop", async () => {
    const run = world({ streaming: true });
    await run.step();
    await run.step();
    await run.step();
    run.loopCtx.output.setAwaitingClientCommit(true);
    expect(await run.step()).toEqual([
      "policy stop_hook deny",
      "denied stop_hook 4/3",
      expect.stringMatching(/^history assistant: /),
      "commit latch cleared",
      "trace verification_evidence:opt_out:harness_stop",
      "output restored",
      expect.stringMatching(/^turn_ended draft×1: .* \[unverified\]$/),
      "phase blocked stop_hook",
      "=> complete"
    ]);
  });

  it("does nothing when the hook passes or cannot run", async () => {
    const passes = world({}, async () => ({ blocked: false }));
    expect(await passes.step()).toEqual(["=> null"]);
    const throws = world({}, async () => {
      throw new Error("hook binary missing");
    });
    expect(await throws.step()).toEqual(["=> null"]);
  });

  it("completes a stopped run as aborted without running the hook", async () => {
    let ran = false;
    const run = world({}, async () => {
      ran = true;
      return { blocked: true };
    });
    const abort = new AbortController();
    abort.abort();
    Object.assign(run.tctx, { abortSignal: abort.signal });
    const lines = await run.step();
    expect(ran).toBe(false);
    expect(lines).toEqual(["trace verification_evidence:opt_out:aborted", "=> complete"]);
    run.members.owner.runStopHook = undefined;
    expect(await run.step()).toEqual(lines);
  });
});

describe("recovery obligation gate effects", () => {
  function world() {
    const run = effectWorld();
    run.loopCtx.qaGateState.skillBuildRecoveryOpen = true;
    const gate = () =>
      runRecoveryObligationGate({
        host: run.host,
        tctx: run.tctx,
        discardCurrentAssistantTurn: run.gate.discardCurrentAssistantTurn
      });
    return { ...run, step: () => run.effectsOf(gate) };
  }

  it("steers with a control that retires when the obligation is met, then takes the draft", async () => {
    const run = world();
    expect(await run.step()).toEqual([
      "spend qa_global:recovery_obligation 1/2",
      "control recovery-obligation one-shot with-predicate",
      "trace turn_discarded recovery_obligation_open",
      "draft discarded recovery_obligation_open (visible)",
      "output restored",
      "=> retry qa_global:recovery_obligation"
    ]);
    const entry = run.host.activeRunControls.get("recovery-obligation");
    expect(entry?.isResolved?.(CONTEXT)).toBe(false);
    run.loopCtx.qaGateState.skillBuildRecoveryOpen = false;
    expect(entry?.isResolved?.(CONTEXT)).toBe(true);
  });

  it("passes once its budget is spent", async () => {
    const run = world();
    await run.step();
    await run.step();
    expect(await run.step()).toEqual(["denied qa_global:recovery_obligation 3/2", "=> null"]);
  });
});

describe("open work gate effects", () => {
  function world(options: EffectWorldOptions = {}) {
    const run = effectWorld(options);
    run.members.owner.getTodos = () => [
      { id: "t1", content: "Write the summary", status: "pending" }
    ];
    run.loopCtx.shouldEnforceFinalQaGate = () => true;
    return { ...run, step: () => run.effectsOf(() => runStructuralYieldGate(run.gate, false)) };
  }

  const reminder = ["arm open_work", "control open-work one-shot with-predicate"];
  const note = expect.stringMatching(/^history system: /);

  /** The answer is delivered with the list: note held, draft recommitted, turn completed. */
  const delivered = (reason: string) => [
    "open work note held",
    "trace turn_discarded undefined",
    "draft discarded  (visible)",
    "output restored",
    note,
    "open work accepted",
    "trace verification_evidence:opt_out:structural_gates_only",
    "output restored",
    expect.stringMatching(/^turn_ended draft×1: /),
    `phase completing ${reason}`,
    "=> complete"
  ];

  it("takes the draft back, then steers one reminder", async () => {
    expect(await world().step()).toEqual([
      "phase verifying qa_gate",
      "spend qa_global:open_work 1/1",
      "trace turn_discarded open_work_incomplete",
      "draft discarded open_work_incomplete (visible)",
      "output restored",
      ...reminder,
      "=> retry qa_global:open_work"
    ]);
  });

  it("delivers with the open list once the reminder is spent", async () => {
    const run = world();
    await run.step();
    expect(await run.step()).toEqual([
      "phase verifying qa_gate",
      "denied qa_global:open_work 2/1",
      ...delivered("open_work_accepted_budget_spent")
    ]);
  });

  /** An ask run whose active steer already authorizes a final answer. */
  function authorizeDone(run: ReturnType<typeof world>): void {
    Object.assign(run.loopCtx.taskHarness, { actClass: "ask" });
    run.loopCtx.armRecoveryMode({
      kind: "explore_exhausted",
      requiredNextAction: "finish_with_done"
    } as never);
  }

  const reminderCount = (run: ReturnType<typeof world>) =>
    run.host.recoveryCount(qaBudget("open_work").budgetKey, "submit");

  it("delivers at once when a steer already authorized Done, spending nothing", async () => {
    const run = world();
    authorizeDone(run);
    // A spend or a denial would be written down as a line of its own.
    expect(await run.step()).toEqual([
      "phase verifying qa_gate",
      ...delivered("open_work_accepted_by_steer")
    ]);
    expect(reminderCount(run)).toBe(0);
  });

  it("a steer delivers even when the reminder was already spent, traced as accepted by steer", async () => {
    const run = world();
    await run.step();
    // The reminder's own recovery is over before the steer arrives.
    run.loopCtx.clearRecoveryMode();
    authorizeDone(run);
    expect(await run.step()).toEqual([
      "phase verifying qa_gate",
      ...delivered("open_work_accepted_by_steer")
    ]);
    expect(reminderCount(run)).toBe(1);
  });

  it("a later QA nudge in the same run still has its full room after a steered delivery", async () => {
    const run = world();
    authorizeDone(run);
    await run.step();
    run.loopCtx.qaGateState.skillBuildRecoveryOpen = true;
    // As many attempts of other subjects as leave one under the cross-subject total.
    for (let index = 1; index < RECOVERY_BUDGETS.qaGate.totalLimit; index++) {
      run.loopCtx.qaNudgeAbsoluteCounts.set(`earlier_${index}`, 1);
    }
    const lines = await run.effectsOf(() =>
      runRecoveryObligationGate({
        host: run.host,
        tctx: run.tctx,
        discardCurrentAssistantTurn: run.gate.discardCurrentAssistantTurn
      })
    );
    expect(lines[0]).toBe("spend qa_global:recovery_obligation 1/2");
    expect(lines.at(-1)).toBe("=> retry qa_global:recovery_obligation");
  });

  it("holds the note for the final tier instead of delivering", async () => {
    const run = world();
    run.loopCtx.resolveDoneGateEvidenceTierSync = () => "major";
    await run.step();
    expect(await run.step()).toEqual([
      "phase verifying qa_gate",
      "denied qa_global:open_work 2/1",
      "open work note held",
      "trace turn_discarded undefined",
      "draft discarded  (visible)",
      "output restored",
      note,
      "open work accepted",
      "output restored",
      "=> yield_passed"
    ]);
  });
});
