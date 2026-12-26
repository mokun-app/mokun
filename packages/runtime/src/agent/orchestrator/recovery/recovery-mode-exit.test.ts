import { describe, expect, it, vi } from "vitest";

import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import {
  buildFailureRecoveryMode,
  buildToolCycleRecoveryMode
} from "../../policy/recovery/recovery-mode-builders.js";
import { resolveRecoveryMoveExit } from "./recovery-mode-exit.js";
import { buildPendingBackgroundWorkRecoveryMode } from "../../policy/recovery/recovery-mode-background-wait.js";
import { SubmitInputState } from "../host-submit-input-state.js";
import { ToolSurfaceState } from "../host-tool-surface-state.js";

vi.mock("../sub-agent-spawn-turn.js", () => ({
  processSubAgentSpawnTurn: vi.fn(
    async (options: {
      spawnCalls: ProviderToolCall[];
      history: { addMessage(message: unknown): void };
    }) => {
      for (const call of options.spawnCalls) {
        options.history.addMessage({
          role: "tool",
          tool_call_id: call.id,
          content: "sub-agent done"
        });
      }
    }
  )
}));

function call(name: string, args: Record<string, unknown>, id = `${name}-1`): ProviderToolCall {
  return { id, type: "function", function: { name, arguments: JSON.stringify(args) } };
}

function armed(mode: Parameters<LoopTurnContext["armRecoveryMode"]>[0]): LoopTurnContext {
  const ctx = new LoopTurnContext();
  expect(ctx.armRecoveryMode(mode).outcome).toBe("armed");
  return ctx;
}

describe("resolveRecoveryMoveExit", () => {
  it("clears a tool cycle on a successful call outside the cycle, not on the cycle or a failure", () => {
    const cycle = call("workspace_read", { path: "src/a.ts" });
    const ctx = armed(
      buildToolCycleRecoveryMode("cycle", ["workspace_read"], true, [
        `workspace_read${JSON.stringify({ path: "src/a.ts" })}`
      ])
    );
    resolveRecoveryMoveExit(ctx, [{ call: cycle, content: "file body" }]);
    expect(ctx.activeRecoveryMode?.kind).toBe("tool_cycle");
    const other = call("workspace_read", { path: "src/b.ts" });
    resolveRecoveryMoveExit(ctx, [{ call: other, content: "Failed: missing" }]);
    expect(ctx.activeRecoveryMode?.kind).toBe("tool_cycle");
    resolveRecoveryMoveExit(ctx, [{ call: other, content: "file body" }]);
    expect(ctx.activeRecoveryMode).toBeNull();
  });

  it("clears failure recovery once a call succeeds after the streak", () => {
    const ctx = armed(buildFailureRecoveryMode("three failures"));
    const read = call("workspace_read", { path: "src/a.ts" });
    resolveRecoveryMoveExit(ctx, [{ call: read, content: "Failed: nope" }]);
    expect(ctx.activeRecoveryMode?.kind).toBe("failure_recovery");
    resolveRecoveryMoveExit(ctx, [{ call: read, content: "file body" }]);
    expect(ctx.activeRecoveryMode).toBeNull();
  });
});

describe("sub-agent batch resolves the background wait mode", () => {
  it("clears wait_on_background_task after a subagent_task wait ran", async () => {
    const { runSpawnSubAgentsPhase } = await import("../phases/execute-tools-subagents.js");
    const loopCtx = armed(
      buildPendingBackgroundWorkRecoveryMode([{ id: "subagent-1", kind: "subagent" }])
    );
    expect(loopCtx.activeRecoveryMode?.requiredNextAction).toBe("wait_on_background_task");
    const messages: Array<Record<string, unknown>> = [];
    const host = {
      submitInput: new SubmitInputState(),
      id: "orch-1",
      workspaceRoot: "/tmp/ws",
      turnState: { current: "executing" },
      transitionTurn: vi.fn(),
      subAgentHandler: {},
      toolSurface: new ToolSurfaceState(),
      eventEmitter: { emit: vi.fn() },
      history: {
        addMessage: (message: Record<string, unknown>) => messages.push(message),
        getHistory: () => messages
      },
      _filesCreatedBySubAgents: new Set<string>()
    };
    await runSpawnSubAgentsPhase(
      host as never,
      { role: "main", loopCtx, abortSignal: new AbortController().signal } as never,
      [call("subagent_task", { action: "wait", agent_id: "subagent-1" })]
    );
    expect(loopCtx.activeRecoveryMode).toBeNull();
  });
});
