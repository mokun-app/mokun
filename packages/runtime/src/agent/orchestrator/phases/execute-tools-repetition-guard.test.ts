import { describe, expect, it, vi } from "vitest";

import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import { LoopGuard } from "../loop-guards.js";
import { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import {
  batchObservesLiveState,
  checkToolCallRepetitionGuard,
  judgeObservationBatch,
  type RepetitionGuardHost
} from "./execute-tools-repetition-guard.js";
import { setStructuredRunControl } from "../run-controls.js";
import { armingStructuredControl } from "../run-control-test-support.js";
import type { TurnContext } from "./types.js";
import { RECOVERY_BUDGETS } from "../../turn/run/recovery-budgets.js";

const OBSERVATION_STALL_STEER_LIMIT = RECOVERY_BUDGETS.observationStalled.limit;

vi.mock("../run-controls.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../run-controls.js")>()),
  setStructuredRunControl: vi.fn()
}));

let seq = 0;
function call(name: string, args: Record<string, unknown>): ProviderToolCall {
  return {
    id: `${name}-${seq++}`,
    type: "function",
    function: { name, arguments: JSON.stringify(args) }
  };
}

function makeHost() {
  const history: Array<{ role: string; content: string }> = [];
  const spent = new Map<string, number>();
  const emitted: Array<Record<string, unknown>> = [];
  const host = {
    id: "orch-1",
    eventEmitter: { emit: (event: Record<string, unknown>) => emitted.push(event) },
    loopGuard: new LoopGuard(),
    history: { addMessage: (message: { role: string; content: string }) => history.push(message) },
    recordRecovery: vi.fn((input: { budgetKey: string }, limit: number) => {
      const attempt = (spent.get(input.budgetKey) ?? 0) + 1;
      spent.set(input.budgetKey, attempt);
      return { ...input, attempt, limit, allowed: attempt <= limit, scopeId: "s" };
    })
  };
  return {
    host: host as unknown as RepetitionGuardHost,
    history,
    emitted,
    loopGuard: host.loopGuard
  };
}

const tctx = (): TurnContext => ({ loopCtx: new LoopTurnContext() }) as unknown as TurnContext;

describe("batchObservesLiveState", () => {
  it("counts a read-only shell command as an observation, never a mutating one, a start or a search", () => {
    expect(batchObservesLiveState([call("shell_exec", { command: "git status" })])).toBe(true);
    expect(
      batchObservesLiveState([
        call("shell_exec", { command: "curl -X POST https://example.test/h" })
      ])
    ).toBe(false);
    expect(batchObservesLiveState([call("shell_start", { command: "npm run dev" })])).toBe(false);
    expect(batchObservesLiveState([call("workspace_search", { query: "retry" })])).toBe(false);
  });
});

describe("identical shell commands are judged by their result", () => {
  const health = () => call("shell_exec", { command: "git status" });

  it("runs the same command every time while its output differs", async () => {
    const { host, history, loopGuard } = makeHost();
    const outputs = ["M a.ts", "M a.ts\nM b.ts", "clean", "clean\n?? c.ts"];
    for (const output of outputs) {
      const batch = [health()];
      expect(await checkToolCallRepetitionGuard(host, tctx(), batch)).toBeNull();
      judgeObservationBatch(host, new LoopTurnContext(), batch, [
        { name: "shell_exec", content: output }
      ]);
    }
    expect(history).toEqual([]);
    expect(host.recordRecovery).not.toHaveBeenCalled();
    expect(loopGuard.checkRepetition([health()], true).shouldWarn).toBe(false);
  });

  it("does not count a test run that only prints another duration as a change", () => {
    const { host } = makeHost();
    const run = (ms: number) => [{ name: "shell_exec", content: `3 passed\nDuration  ${ms}ms` }];
    const batch = () => [call("shell_exec", { command: "git log --oneline -3" })];
    judgeObservationBatch(host, new LoopTurnContext(), batch(), run(812));
    judgeObservationBatch(host, new LoopTurnContext(), batch(), run(954));
    expect(host.recordRecovery).toHaveBeenCalledTimes(1);
  });

  it("steers once on repeated identical results, every call having run", async () => {
    const { host } = makeHost();
    const ctx = new LoopTurnContext();
    const register = armingStructuredControl(ctx);
    vi.mocked(setStructuredRunControl).mockImplementation((_host, key, state, options) =>
      register(key, state, options)
    );
    for (let i = 0; i < 5; i++) {
      const batch = [call("shell_exec", { command: "ls -la" })];
      // The ring only bounds the run from the third identical result on; the
      // first calls are never rejected.
      if (i < 3) expect(await checkToolCallRepetitionGuard(host, tctx(), batch)).toBeNull();
      judgeObservationBatch(host, ctx, batch, [{ name: "shell_exec", content: "CONTAINER ID" }]);
    }
    expect(host.recordRecovery).toHaveBeenCalledTimes(1);
    expect(host.recordRecovery).toHaveBeenCalledWith(
      expect.objectContaining({ budgetKey: "observation_stalled" }),
      OBSERVATION_STALL_STEER_LIMIT
    );
    expect(ctx.activeRecoveryMode).not.toBeNull();
  });
});

describe("identical calls of a non-observer stay a loop", () => {
  it("does not run the second identical mutating shell command", async () => {
    const { host, history } = makeHost();
    const post = () => [call("shell_exec", { command: "curl -X POST https://example.test/hook" })];
    expect(await checkToolCallRepetitionGuard(host, tctx(), post())).toBeNull();
    expect(await checkToolCallRepetitionGuard(host, tctx(), post())).not.toBeNull();
    expect(history[0]?.content).toContain("status=not_run code=repeated_call count=2");
  });

  it("settles the step of a call it did not run with the rejection", async () => {
    const { host, emitted } = makeHost();
    const post = () => [call("shell_exec", { command: "curl -X POST https://example.test/hook" })];
    await checkToolCallRepetitionGuard(host, tctx(), post());
    const second = post();
    await checkToolCallRepetitionGuard(host, tctx(), second);
    expect(emitted).toEqual([
      expect.objectContaining({
        type: "tool_result",
        toolCallId: second[0]!.id,
        toolName: "shell_exec",
        output: expect.stringContaining("status=not_run code=repeated_call count=2")
      })
    ]);
  });

  it("does not run the second identical workspace_search", async () => {
    const { host, history } = makeHost();
    const search = () => [call("workspace_search", { query: "retry budget" })];
    expect(await checkToolCallRepetitionGuard(host, tctx(), search())).toBeNull();
    const second = await checkToolCallRepetitionGuard(host, tctx(), search());
    expect(second).not.toBeNull();
    expect(history[0]?.content).toContain("status=not_run code=repeated_call count=2");
  });
});

describe("identical-call abort", () => {
  it("goes straight to the router diagnosis and never refreshes the tool surface", async () => {
    const { host } = makeHost();
    const wired = host as unknown as Record<string, unknown>;
    const maybeRefreshToolsForContext = vi.fn(async () => ({ allowed: true }));
    const invokeLoopRecovery = vi.fn(async () => "try another route");
    Object.assign(wired, {
      maybeRefreshToolsForContext,
      invokeLoopRecovery,
      maxLoopRecoveries: 4,
      registry: { has: () => false },
      submitCounters: { loopRecoveryCount: 1, noteLoopRecovery: vi.fn() }
    });
    const post = () => [call("shell_exec", { command: "curl -X POST https://example.test/hook" })];
    let outcome: unknown = null;
    for (let i = 0; i < 3; i++) outcome = await checkToolCallRepetitionGuard(host, tctx(), post());
    expect(outcome).not.toBeNull();
    expect(invokeLoopRecovery).toHaveBeenCalledTimes(1);
    expect(maybeRefreshToolsForContext).not.toHaveBeenCalled();
  });

  it("ends an identical read loop of a file modified this session through the generic guard", async () => {
    const { host, history } = makeHost();
    const invokeLoopRecovery = vi.fn(async () => "edit instead");
    Object.assign(host as unknown as Record<string, unknown>, {
      invokeLoopRecovery,
      maxLoopRecoveries: 4,
      registry: { has: () => false },
      submitCounters: { loopRecoveryCount: 1, noteLoopRecovery: vi.fn() }
    });
    const loopCtx = new LoopTurnContext();
    loopCtx.files.filesModifiedThisSession.set("src/a.ts", "workspace_replace");
    const turn = { loopCtx } as unknown as TurnContext;
    const read = () => [call("workspace_read", { path: "src/a.ts" })];
    const batches = [read(), read(), read()];
    expect(await checkToolCallRepetitionGuard(host, turn, batches[0]!)).toBeNull();
    expect(await checkToolCallRepetitionGuard(host, turn, batches[1]!)).not.toBeNull();
    expect(await checkToolCallRepetitionGuard(host, turn, batches[2]!)).not.toBeNull();
    expect(invokeLoopRecovery).toHaveBeenCalledTimes(1);
    expect(history.map((m) => (m as { tool_call_id?: string }).tool_call_id)).toEqual([
      batches[1]![0]!.id,
      batches[2]![0]!.id
    ]);
    expect(history.at(-1)?.content).toContain("code=repeated_call_rejected");
  });
});

describe("identical call past the recovery budget", () => {
  it("answers every call of the batch before the run stops", async () => {
    const { host, history, emitted, loopGuard } = makeHost();
    const toolCalls = [call("workspace_read", { path: "notes.md" })];
    vi.spyOn(loopGuard, "checkRepetition").mockReturnValue({
      shouldAbort: true,
      shouldWarn: false,
      count: 4
    } as ReturnType<LoopGuard["checkRepetition"]>);
    Object.assign(host, {
      maxLoopRecoveries: 0,
      submitCounters: { noteLoopRecovery: () => {}, loopRecoveryCount: 0 },
      transitionTurn: () => {},
      turnState: { current: "executing", isTerminal: () => false },
      emitTurnEndedToClient: () => {}
    });

    await checkToolCallRepetitionGuard(host, tctx(), toolCalls);

    expect(history[0]).toMatchObject({ role: "tool", tool_call_id: toolCalls[0]!.id });
    expect(emitted.some((event) => event.type === "tool_result")).toBe(true);
  });
});
