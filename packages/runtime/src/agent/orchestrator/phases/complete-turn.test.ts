import { describe, expect, it, vi } from "vitest";
import { completeTurn, stopWithAnswer } from "./complete-turn.js";
import { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import { TurnStateMachine } from "../turn-state-machine.js";
import type { OrchestratorHost, TurnContext } from "./types.js";
import { verificationOptOut } from "./completion-verification.js";

function makeHost(): OrchestratorHost & {
  emitted: Array<{ type: string; content?: string }>;
} {
  const emitted: Array<{ type: string; content?: string }> = [];
  const turnState = new TurnStateMachine();
  turnState.beginSubmit();
  turnState.transition("assembling");
  turnState.transition("streaming");
  turnState.transition("interpreting");
  return {
    emitted,
    id: "test-orch",
    eventEmitter: {
      emit: (event: { type: string; content?: string }) => {
        emitted.push({
          type: event.type,
          ...(event.content !== undefined ? { content: event.content } : {})
        });
      }
    },
    turnState,
    transitionTurn: (to: string, reason?: string) => turnState.transition(to as never, reason),
    history: { addMessage: vi.fn() },
    emitTurnEndedToClient: (content: string, _reasoning?: string, _tools?: unknown[]) => {
      emitted.push({ type: "turn_ended", content });
    }
  } as unknown as OrchestratorHost & { emitted: Array<{ type: string; content?: string }> };
}

function makeTctx(_host: OrchestratorHost): TurnContext {
  const loopCtx = new LoopTurnContext();
  return {
    loopCtx,
    runBlocked: false,
    traceOutcome: "completed",
    abortSignal: new AbortController().signal
  } as unknown as TurnContext;
}

describe("completeTurn funnel", () => {
  it("sets completedNormally and emits turn_ended for a normal deliver (L5/L6)", () => {
    const host = makeHost();
    const tctx = makeTctx(host);

    const result = completeTurn(host, tctx, {
      content: "Done — the app is implemented.",
      reason: "gate_deliver",
      verification: verificationOptOut("chat_mode_no_writes")
    });

    expect(result).toEqual({ kind: "complete" });
    expect(tctx.loopCtx.output.completedNormally).toBe(true);
    expect(host.emitted.some((e) => e.type === "turn_ended")).toBe(true);
    expect(tctx.loopCtx.output.totalOutput).toContain("Done — the app is implemented.");
    expect(tctx.runBlocked).toBe(false);
  });

  it("never splits a surrogate pair when the output cap cuts the answer", () => {
    const lone = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
    for (const room of [11, 12]) {
      const host = makeHost();
      const tctx = makeTctx(host);
      tctx.loopCtx.output.append("x".repeat(200_000 - room));

      completeTurn(host, tctx, {
        content: "\u{1F600}".repeat(20),
        reason: "gate_deliver",
        verification: verificationOptOut("chat_mode_no_writes")
      });

      expect(tctx.loopCtx.output.totalOutput.length).toBeGreaterThan(200_000 - room);
      expect(tctx.loopCtx.output.totalOutput).not.toMatch(lone);
    }
  });

  it("marks blocked soft-stops completedNormally so max-turns cannot double-fire (L7)", () => {
    const host = makeHost();
    const tctx = makeTctx(host);

    completeTurn(host, tctx, {
      outcome: "blocked",
      content: "Task budget exceeded.",
      reason: "task_budget",
      verification: verificationOptOut("harness_stop")
    });

    expect(tctx.loopCtx.output.completedNormally).toBe(true);
    expect(tctx.runBlocked).toBe(true);
    expect(host.turnState.current).toBe("blocked");
    // The max-turns gate keys off !completedNormally — with the flag set it
    // must not also append a contradictory halt message.
    expect(tctx.loopCtx.output.completedNormally).toBe(true);
  });

  it("does not set completedNormally on abort", () => {
    const host = makeHost();
    const tctx = makeTctx(host);

    completeTurn(host, tctx, {
      outcome: "aborted",
      emitTurnEnded: false,
      verification: verificationOptOut("aborted")
    });

    expect(tctx.loopCtx.output.completedNormally).toBe(false);
    expect(host.emitted.filter((e) => e.type === "turn_ended")).toHaveLength(0);
  });

  it("skips a second turn_ended when execute-tools already emitted one", () => {
    const host = makeHost();
    const tctx = makeTctx(host);
    host.emitTurnEndedToClient("Already shown.", undefined, []);
    host.emitted.length = 0;

    completeTurn(host, tctx, {
      emitTurnEnded: false,
      verification: verificationOptOut("chat_mode_no_writes")
    });

    expect(tctx.loopCtx.output.completedNormally).toBe(true);
    expect(host.emitted).toHaveLength(0);
  });

  it("restores counters after discard+recommit", () => {
    const host = makeHost();
    const tctx = makeTctx(host);
    tctx.loopCtx.output.append("wiped");
    tctx.loopCtx.output.setDeliverable("");

    completeTurn(host, tctx, {
      emitTurnEnded: false,
      restoreCounters: {
        totalOutput: "prior answer\n",
        lastSubstantialDeliverable: "prior answer"
      },
      transition: "completing",
      reason: "open_work_accepted_by_steer",
      verification: verificationOptOut("chat_mode_no_writes")
    });

    expect(tctx.loopCtx.output.totalOutput).toBe("prior answer\n");
    expect(tctx.loopCtx.output.lastSubstantialDeliverable).toBe("prior answer");
    expect(host.turnState.current).toBe("completing");
  });

  it("allows harness_stop after writes under the proportional final tier", () => {
    const host = makeHost();
    const tctx = makeTctx(host);
    (host as unknown as { responseMode: "code" }).responseMode = "code";
    (host as unknown as { finalQaGateMode: "proportional" }).finalQaGateMode = "proportional";
    tctx.loopCtx.files.filesModifiedThisSession.set("src/a.ts", "workspace_create");

    expect(() =>
      completeTurn(host, tctx, {
        outcome: "blocked",
        emitTurnEnded: false,
        verification: verificationOptOut("harness_stop")
      })
    ).not.toThrow();
  });

  it("publishes canonical status before a clearly non-authoritative blocked draft", () => {
    const host = makeHost();
    const tctx = makeTctx(host);
    tctx.loopCtx.output.setDeliverable("Everything is complete and verified with zero errors.");

    stopWithAnswer(
      host,
      tctx,
      "Verification still failing after 3 attempts — not claiming done.",
      "qa_exhausted_status",
      verificationOptOut("harness_stop")
    );

    const delivery = host.emitted.find((event) => event.type === "turn_ended")?.content;
    expect(delivery).toContain("Everything is complete and verified");
    expect(delivery).toContain("What the model answered, not verified");
    expect(delivery?.indexOf("Verification still failing")).toBeLessThan(
      delivery?.indexOf("Everything is complete and verified") ?? 0
    );
    expect(tctx.loopCtx.output.totalOutput).toContain("What the model answered, not verified");
    expect(tctx.loopCtx.output.totalOutput.indexOf("Verification still failing")).toBeLessThan(
      tctx.loopCtx.output.totalOutput.indexOf("Everything is complete and verified")
    );
  });
});

describe("stopWithAnswer and the pending client commit", () => {
  it("leaves no answer waiting for its commit once the stop published the draft", () => {
    const host = makeHost();
    const tctx = makeTctx(host);
    tctx.loopCtx.output.setDeliverable("The export is finished.");
    tctx.loopCtx.output.setAwaitingClientCommit(true);

    stopWithAnswer(
      host,
      tctx,
      "Verification still failing after 3 attempts — not claiming done.",
      "qa_exhausted_status",
      verificationOptOut("harness_stop")
    );

    expect(host.emitted.filter((event) => event.type === "turn_ended")).toHaveLength(1);
    expect(tctx.loopCtx.output.answerAwaitingClientCommit).toBe(false);
  });
});

describe("branded retries", () => {
  const recovery = (
    overrides: Partial<import("../../turn/run/recovery-engine.js").RecoveryEvent> = {}
  ) => ({
    kind: "response_repair" as const,
    subject: "test",
    causeCode: "test",
    budgetKey: "test_budget",
    scopeId: "submit-1",
    attempt: 1,
    cause: "test",
    remedy: "test",
    scope: "submit" as const,
    allowed: true,
    limit: 2,
    ...overrides
  });

  it("brands productive retries", async () => {
    const { continueAfterProgress, retryCause } = await import("./complete-turn.js");
    expect(retryCause(continueAfterProgress("tool_batch_executed"))).toEqual({
      kind: "progress",
      reason: "tool_batch_executed"
    });
  });

  it("rejects denied and unbounded recovery retries", async () => {
    const { retryAfterRecovery } = await import("./complete-turn.js");
    expect(() => retryAfterRecovery(recovery({ allowed: false }))).toThrow(/denied/);
    expect(() => retryAfterRecovery(recovery({ limit: 65 }))).toThrow(/bounds/);
  });
});
