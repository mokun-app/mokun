import { beforeEach, describe, expect, it, vi } from "vitest";

const postEffects = vi.hoisted(() => ({ action: "none" as unknown }));
vi.mock("../tool-call/tool-call-post-effects.js", () => ({
  applyRegularToolPostEffects: vi.fn(async () => postEffects.action)
}));

vi.mock("./abort-summary.js", () => ({ completeAbortedTurn: vi.fn(async () => ({})) }));

import { runPostToolBatchEffects, settleAbortedBatch } from "./execute-tools-post-batch.js";
import { applyRegularToolPostEffects } from "../tool-call/tool-call-post-effects.js";
import { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import { TurnStateMachine } from "../turn-state-machine.js";
import type { ExecutePhaseHost, FinalizePhaseHost } from "./phase-hosts.js";
import type { OrchestratorHost, TurnContext } from "./types.js";
import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import { UntrustedContentLedger } from "../../provenance/untrusted-content-ledger.js";
import { SubmitInputState } from "../host-submit-input-state.js";
import { hostStub } from "../host-stub-test-support.js";
import { testBudget } from "../recovery/recovery-budget-test-support.js";

function call(id: string, name: string): ProviderToolCall {
  return { id, type: "function", function: { name, arguments: "{}" } };
}

function fixture(registryNames: string[] = ["workspace_verify_project"]) {
  const history: Array<{ role: string; tool_call_id?: string; content?: string }> = [];
  const turnState = new TurnStateMachine();
  turnState.beginSubmit();
  const maybeRefreshToolsForContext = vi.fn(async () => null);
  const resetSubmitRecoveryBudget = vi.fn();
  const host = hostStub<OrchestratorHost & ExecutePhaseHost & FinalizePhaseHost>({
    owner: {},
    submitInput: new SubmitInputState(),
    resetSubmitRecoveryBudget,
    id: "orch",
    workspaceRoot: "/tmp/none",
    turnState,
    transitionTurn: (to: string, reason?: string) => turnState.transition(to as never, reason),
    registry: {
      has: (name: string) => registryNames.includes(name),
      all: () => registryNames.map((name) => ({ name }))
    },
    history: {
      addMessage: (message: { role: string; tool_call_id?: string; content?: string }) =>
        history.push(message),
      addSystemNoticeOnce: vi.fn(),
      getHistory: () => history
    },
    eventEmitter: { emit: vi.fn() },
    emitTurnEndedToClient: vi.fn(),
    maybeRefreshToolsForContext,
    modelProfileCache: new Map(),
    invokeLoopRecovery: vi.fn(async () => "diagnosis"),
    setRunControl: vi.fn()
  });
  const loopCtx = new LoopTurnContext({ responseMode: "code" });
  const tctx = {
    role: "main",
    loopCtx,
    modelProfile: { preferredEditFormat: "diff" },
    abortSignal: new AbortController().signal,
    contextBudget: 0,
    selectedModel: "test-model",
    runBlocked: false,
    traceOutcome: "completed"
  } as unknown as TurnContext;
  return { host, tctx, loopCtx, history, maybeRefreshToolsForContext, resetSubmitRecoveryBudget };
}

beforeEach(() => {
  postEffects.action = "none";
});

describe("runPostToolBatchEffects", () => {
  it("refunds the failing-batch ceiling when a batch changed the workspace, not when it failed", async () => {
    const f = fixture(["workspace_replace", "shell_exec"]);
    const row = (id: string, name: string, content: string) => ({ id, name, content }) as never;
    await runPostToolBatchEffects(
      f.host,
      f.tctx,
      [call("t1", "shell_exec")],
      [],
      [row("t1", "shell_exec", "Error: 3 tests failed")],
      [],
      ""
    );
    expect(f.resetSubmitRecoveryBudget).not.toHaveBeenCalled();
    await runPostToolBatchEffects(
      f.host,
      f.tctx,
      [call("w1", "workspace_replace")],
      [],
      [row("w1", "workspace_replace", "replaced 1 occurrence")],
      [],
      ""
    );
    expect(f.resetSubmitRecoveryBudget).toHaveBeenCalledWith("loop_global:failures_total");
  });

  it("forwards an absolute ceiling to the one recovery facade", async () => {
    const f = fixture();
    const recordRecovery = vi.fn(() => ({ allowed: true, attempt: 1, limit: 8 }));
    (f.host as unknown as { recordRecovery: unknown }).recordRecovery = recordRecovery;
    await runPostToolBatchEffects(f.host, f.tctx, [call("t1", "shell_exec")], [], [], [], "");
    const ctx = vi.mocked(applyRegularToolPostEffects).mock.calls.at(-1)![0];
    const ceiling = { budgetKey: "loop_global:failures_absolute", limit: 16 };
    ctx.requestLoopRecovery({
      subject: "s",
      cause: "c",
      remedy: "r",
      ...testBudget("loop_global:failures_total", 8, ceiling)
    });
    expect(recordRecovery).toHaveBeenCalledWith(expect.anything(), 8, ceiling);
  });

  it("diagnoses a stuck loop through the host's one role-aware recovery call", async () => {
    const f = fixture();
    await runPostToolBatchEffects(f.host, f.tctx, [call("t1", "shell_exec")], [], [], [], "");
    const ctx = vi.mocked(applyRegularToolPostEffects).mock.calls.at(-1)![0];
    await expect(ctx.runLoopRecovery("shell_exec", "repeats", "main")).resolves.toBe("diagnosis");
    expect(f.host.invokeLoopRecovery).toHaveBeenCalledWith("shell_exec", "repeats", "main");
  });

  it("answers same-batch spawn_subagent calls before a post-batch stop", async () => {
    postEffects.action = { kind: "stop", reason: "tool_failures_exhausted", stopText: "Paused." };
    const f = fixture();
    const batch = await runPostToolBatchEffects(
      f.host,
      f.tctx,
      [call("r1", "shell_exec")],
      [call("s1", "spawn_subagent"), call("s2", "spawn_subagent")],
      [],
      [],
      ""
    );
    expect(batch.outcome?.kind).toBe("complete");
    const toolResults = f.history.filter((m) => m.role === "tool").map((m) => m.tool_call_id);
    expect(toolResults).toEqual(["s1", "s2"]);
    // Paired before the stop text reaches history.
    const stopIndex = f.history.findIndex((m) => m.role === "assistant");
    expect(stopIndex).toBeGreaterThan(f.history.findIndex((m) => m.tool_call_id === "s2"));
  });

  it("defers a charged retry until same-batch spawns ran, instead of dropping it", async () => {
    const event = {
      kind: "loop_recovery",
      subject: "shell_exec",
      causeCode: "consecutive_tool_failures",
      budgetKey: "loop_global",
      scopeId: "submit-1",
      attempt: 2,
      cause: "the batch failed",
      remedy: "try a different approach",
      scope: "submit",
      allowed: true,
      limit: 3
    } as const;
    postEffects.action = { kind: "retry", event };
    const f = fixture();

    const withSpawns = await runPostToolBatchEffects(
      f.host,
      f.tctx,
      [call("t1", "shell_exec")],
      [call("s1", "spawn_subagent")],
      [],
      [],
      ""
    );
    // The event was already charged: it must come back as a deferred retry
    // (fired after the spawn phase), not vanish behind a plain null.
    expect(withSpawns.outcome).toBeNull();
    expect(withSpawns.deferredRetry).toMatchObject({ budgetKey: "loop_global", attempt: 2 });

    // Without spawns the retry fires immediately, exactly as before.
    postEffects.action = { kind: "retry", event };
    const withoutSpawns = await runPostToolBatchEffects(
      f.host,
      f.tctx,
      [call("t1", "shell_exec")],
      [],
      [],
      [],
      ""
    );
    expect(withoutSpawns.outcome).not.toBeNull();
    expect(withoutSpawns.deferredRetry).toBeUndefined();
  });
});

describe("settleAbortedBatch", () => {
  const recordHost = () => ({
    untrustedContentLedger: new UntrustedContentLedger(),
    gateway: {
      getProviderIdentity: () => "test",
      getEndpointUrl: () => "http://127.0.0.1:1/v1"
    },
    activeToolSnapshot: undefined,
    middlewares: [],
    resolveAttachments: () => []
  });
  it("answers a call cancelled mid-handler in history but books no post-effects for it", async () => {
    const f = fixture(["shell_exec", "workspace_verify_project"]);
    Object.assign(f.host, recordHost());
    vi.mocked(applyRegularToolPostEffects).mockClear();
    const cancelled = JSON.stringify({
      success: false,
      error: "cancelled by user",
      code: "aborted"
    });
    await settleAbortedBatch(
      f.host as never,
      f.tctx,
      {
        regularCalls: [call("v1", "workspace_verify_project")],
        results: [
          {
            id: "v1",
            name: "workspace_verify_project",
            content: cancelled,
            modelContent: cancelled,
            unrun: "cancelled"
          }
        ]
      },
      [],
      ""
    );
    expect(applyRegularToolPostEffects).not.toHaveBeenCalled();
    expect(f.history.map((m) => m.tool_call_id)).toEqual(["v1"]);
  });

  it("still books a call that ran before the cancel", async () => {
    const f = fixture(["shell_exec"]);
    Object.assign(f.host, recordHost());
    vi.mocked(applyRegularToolPostEffects).mockClear();
    await settleAbortedBatch(
      f.host as never,
      f.tctx,
      {
        regularCalls: [call("a1", "shell_exec")],
        results: [{ id: "a1", name: "shell_exec", content: "ok", modelContent: "ok" }]
      },
      [],
      ""
    );
    expect(applyRegularToolPostEffects).toHaveBeenCalledTimes(1);
  });
});
