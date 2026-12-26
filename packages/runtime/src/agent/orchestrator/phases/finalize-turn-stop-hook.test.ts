import { describe, expect, it, vi } from "vitest";

import { runStopHookGate, whenStopHooksSettled } from "./finalize-turn-stop-hook.js";
import { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import { SubmitCounterState } from "../host-submit-counters-state.js";
import { TurnStateMachine } from "../turn-state-machine.js";
import type { TurnContext } from "./types.js";

function fixture(aborted: boolean) {
  const turnState = new TurnStateMachine();
  turnState.beginSubmit();
  const runStopHook = vi.fn(async () => ({ blocked: false }));
  const host = {
    id: "orch",
    submitCounters: new SubmitCounterState(),
    turnState,
    transitionTurn: (to: string, reason?: string) => turnState.transition(to as never, reason),
    emitTurnEndedToClient: vi.fn(),
    owner: { runStopHook }
  } as unknown as Parameters<typeof runStopHookGate>[0]["host"];
  const abort = new AbortController();
  if (aborted) abort.abort();
  const tctx = {
    loopCtx: new LoopTurnContext(),
    abortSignal: abort.signal,
    runBlocked: false,
    traceOutcome: "completed"
  } as unknown as TurnContext;
  return { host, tctx, runStopHook };
}

describe("Stop hook gate", () => {
  it("never starts the user's hook for a cancelled run", async () => {
    const { host, tctx, runStopHook } = fixture(true);
    const outcome = await runStopHookGate({
      host,
      tctx,
      discardCurrentAssistantTurn: vi.fn(),
      assistantText: "done"
    });
    expect(outcome?.kind).toBe("complete");
    expect(tctx.loopCtx.output.completedNormally).toBe(false);
    expect(runStopHook).not.toHaveBeenCalled();
  });

  it("runs the hook for a live run", async () => {
    const { host, tctx, runStopHook } = fixture(false);
    const outcome = await runStopHookGate({
      host,
      tctx,
      discardCurrentAssistantTurn: vi.fn(),
      assistantText: "done"
    });
    expect(outcome).toBeNull();
    expect(runStopHook).toHaveBeenCalledTimes(1);
  });
});

describe("Stop hook still running when the user stops", () => {
  it("ends the run without waiting for the hook", async () => {
    const { host, tctx } = fixture(false);
    const stop = new AbortController();
    Object.assign(tctx, { abortSignal: stop.signal });
    Object.assign(host, {
      owner: {
        runStopHook: () => {
          setImmediate(() => stop.abort());
          return new Promise<never>(() => undefined);
        }
      }
    });

    const outcome = await runStopHookGate({
      host,
      tctx,
      discardCurrentAssistantTurn: vi.fn(),
      assistantText: "done"
    });

    expect(outcome?.kind).toBe("complete");
    expect(tctx.loopCtx.output.completedNormally).toBe(false);
  });
});

describe("Stop hook still running after its run was stopped", () => {
  it("settles only once the hook itself has ended", async () => {
    const { host, tctx } = fixture(false);
    const stop = new AbortController();
    let endHook = (): void => {};
    Object.assign(tctx, { abortSignal: stop.signal });
    Object.assign(host, {
      owner: {
        runStopHook: () =>
          new Promise<{ blocked: boolean }>((resolve) => {
            endHook = () => resolve({ blocked: false });
            setImmediate(() => stop.abort());
          })
      }
    });
    await runStopHookGate({
      host,
      tctx,
      discardCurrentAssistantTurn: vi.fn(),
      assistantText: "done"
    });

    let settled = false;
    const waiting = whenStopHooksSettled(stop.signal).then(() => {
      settled = true;
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(settled).toBe(false);

    endHook();
    await waiting;
    expect(settled).toBe(true);
  });
});
