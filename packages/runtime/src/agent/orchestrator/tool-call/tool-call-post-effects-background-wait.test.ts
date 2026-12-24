import { beforeEach, describe, expect, it, vi } from "vitest";

const shellTasks = vi.hoisted(() => ({ running: [] as Array<{ id: string }> }));
vi.mock("../../../tools/definitions/handlers/shell/shell-task-manager.js", () => ({
  listRunningShellTasks: () => shellTasks.running
}));
vi.mock("../../../tools/definitions/handlers/shell/shell-task-owner.js", () => ({
  currentShellTaskOwner: () => ({ orchestrator: "orch-1" })
}));

import { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import { defaultTaskHarnessContext } from "../../greenfield-task-detection.js";
import {
  applyBackgroundWaitEscalation,
  WAIT_SHAPE_RECOVERY_AFTER,
  isWaitShapeCommand
} from "./tool-call-post-effects-background-wait.js";
import type { PostEffectContext } from "./tool-call-post-effects-context.js";
import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import { armingStructuredControl } from "../run-control-test-support.js";

function sleepCall(id: string, seconds: number): ProviderToolCall {
  return {
    id,
    type: "function",
    function: {
      name: "shell_exec",
      arguments: JSON.stringify({ command: `sleep ${seconds}` })
    }
  };
}

function ranResult(id: string): { id: string; name: string; content: string } {
  return { id, name: "shell_exec", content: "$ sleep (done)" };
}

function waitCall(id: string): ProviderToolCall {
  return {
    id,
    type: "function",
    function: {
      name: "shell_task",
      arguments: JSON.stringify({ action: "wait", task_id: "shell_9", timeout_ms: 60000 })
    }
  };
}

function buildCtx(
  loopCtx: LoopTurnContext,
  calls: ProviderToolCall[],
  results: Array<{ id: string; name: string; content: string; harnessRefusal?: true }>
): { ctx: PostEffectContext; served: string[] } {
  const served: string[] = [];
  const sink = {
    addSystemMessage: (content: string) => served.push(content),
    addStructuredControl: armingStructuredControl(loopCtx, (_key, state) => {
      if (state.kind !== "recovery-mode") return;
      served.push(
        `[${state.kind}:${state.mode.kind}]${state.evidence ? " " + state.evidence : ""}`
      );
    })
  };
  return {
    ctx: {
      regularCalls: calls,
      results,
      loopCtx,
      workspaceRoot: "/tmp",
      sink
    } as unknown as PostEffectContext,
    served
  };
}

beforeEach(() => {
  shellTasks.running = [{ id: "shell_9" }];
});

describe("applyBackgroundWaitEscalation", () => {
  it("counts wait-shape commands and serves the RecoveryMode with live handles at the threshold", () => {
    const loopCtx = new LoopTurnContext({
      taskHarness: { ...defaultTaskHarnessContext(), servingClass: "local_fragile" }
    });

    const first = buildCtx(loopCtx, [sleepCall("a", 15)], [ranResult("a")]);
    applyBackgroundWaitEscalation(first.ctx);
    expect(loopCtx.steering.waitShapeCommands).toBe(1);
    expect(first.served).toHaveLength(0);

    const second = buildCtx(loopCtx, [sleepCall("b", 60)], [ranResult("b")]);
    applyBackgroundWaitEscalation(second.ctx);
    expect(loopCtx.steering.waitShapeCommands).toBe(WAIT_SHAPE_RECOVERY_AFTER);
    expect(second.served.some((m) => m.includes("recovery-mode:background_wait"))).toBe(true);
    expect(loopCtx.activeRecoveryMode?.kind).toBe("background_wait");
    expect(loopCtx.activeRecoveryMode?.requiredNextAction).toBe("wait_on_background_task");
    expect(loopCtx.activeRecoveryMode?.suggestedTools).toContain("shell_task");
  });

  it("does not arm the recovery when no task of this orchestrator is running", () => {
    shellTasks.running = [];
    const loopCtx = new LoopTurnContext({
      taskHarness: { ...defaultTaskHarnessContext(), servingClass: "local_fragile" }
    });
    for (const id of ["a", "b", "c"]) {
      const { ctx, served } = buildCtx(loopCtx, [sleepCall(id, 60)], [ranResult(id)]);
      applyBackgroundWaitEscalation(ctx);
      expect(served).toHaveLength(0);
    }
    expect(loopCtx.activeRecoveryMode).toBeFalsy();
  });

  it("neither counts a refused sleep nor lets a refused wait reset the counter", () => {
    const loopCtx = new LoopTurnContext({
      taskHarness: { ...defaultTaskHarnessContext(), servingClass: "local_fragile" }
    });
    const refused = (id: string, name: string) => ({
      id,
      name,
      content: "[permission denied]",
      harnessRefusal: true as const
    });
    applyBackgroundWaitEscalation(
      buildCtx(loopCtx, [sleepCall("a", 60)], [refused("a", "shell_exec")]).ctx
    );
    expect(loopCtx.steering.waitShapeCommands).toBe(0);

    loopCtx.steering.noteWaitShapeCommand();
    applyBackgroundWaitEscalation(
      buildCtx(loopCtx, [waitCall("w")], [refused("w", "shell_task")]).ctx
    );
    expect(loopCtx.steering.waitShapeCommands).toBe(1);
  });

  it("resets the counter when the model engages a background task by handle", () => {
    const loopCtx = new LoopTurnContext();
    for (let i = 0; i < WAIT_SHAPE_RECOVERY_AFTER; i++) loopCtx.steering.noteWaitShapeCommand();

    const { ctx, served } = buildCtx(
      loopCtx,
      [sleepCall("a", 15), waitCall("w")],
      [ranResult("a"), { id: "w", name: "shell_task", content: '{"success":true}' }]
    );
    applyBackgroundWaitEscalation(ctx);
    expect(loopCtx.steering.waitShapeCommands).toBe(0);
    expect(served).toHaveLength(0);
    expect(loopCtx.activeRecoveryMode).toBeFalsy();
  });

  it("ignores non-wait shell results", () => {
    const loopCtx = new LoopTurnContext();
    const { ctx } = buildCtx(
      loopCtx,
      [sleepCall("a", 3)],
      [{ id: "a", name: "shell_exec", content: "$ sleep 3 | (done in 3s)" }]
    );
    applyBackgroundWaitEscalation(ctx);
    expect(loopCtx.steering.waitShapeCommands).toBe(0);
  });
});

describe("sleep runs for a capable model and is read from the call, not the result", () => {
  it("serves nothing and counts nothing for a hosted model", () => {
    const loopCtx = new LoopTurnContext({
      taskHarness: { ...defaultTaskHarnessContext(), servingClass: "hosted" }
    });
    for (const id of ["a", "b", "c"]) {
      const { ctx, served } = buildCtx(loopCtx, [sleepCall(id, 60)], [ranResult(id)]);
      applyBackgroundWaitEscalation(ctx);
      expect(served).toHaveLength(0);
    }
    expect(loopCtx.steering.waitShapeCommands).toBe(0);
    expect(loopCtx.activeRecoveryMode).toBeFalsy();
  });

  it("recognizes the wait shapes and leaves settle pauses alone", () => {
    expect(isWaitShapeCommand("sleep 30")).toBe(true);
    expect(isWaitShapeCommand("sleep 2m")).toBe(true);
    expect(isWaitShapeCommand("until docker info; do sleep 2; done")).toBe(true);
    expect(isWaitShapeCommand("sleep 2 && curl -s localhost:3000")).toBe(false);
    expect(isWaitShapeCommand("sleep 10")).toBe(false);
    expect(isWaitShapeCommand("npm run build")).toBe(false);
  });
});
