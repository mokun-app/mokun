import { describe, expect, it, vi } from "vitest";

import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import type { SubAgentSpawnTurnOptions } from "../sub-agent-spawn-turn.js";
import { runSpawnSubAgentsPhase } from "./execute-tools-subagents.js";
import { SubmitInputState } from "../host-submit-input-state.js";
import { ToolSurfaceState } from "../host-tool-surface-state.js";

const spawnTurns: SubAgentSpawnTurnOptions[] = [];
vi.mock("../sub-agent-spawn-turn.js", () => ({
  processSubAgentSpawnTurn: vi.fn(async (options: SubAgentSpawnTurnOptions) => {
    spawnTurns.push(options);
  })
}));

const spawn: ProviderToolCall = {
  id: "spawn-1",
  type: "function",
  function: {
    name: "spawn_subagent",
    arguments: JSON.stringify({ prompt: "Group the notes", agent_type: "explore" })
  }
};

describe("runSpawnSubAgentsPhase", () => {
  it("briefs a spawned sub-agent with the thinking the live turn sent", async () => {
    const toolSurface = new ToolSurfaceState();
    toolSurface.noteLiveTurnSurface({
      modelId: "local/sample-model",
      livePrefix: [],
      enableThinking: true,
      reasoningEffort: "xhigh"
    });
    const host = {
      submitInput: new SubmitInputState(),
      id: "orch-1",
      workspaceRoot: "/tmp/ws",
      turnState: { current: "executing" },
      transitionTurn: vi.fn(),
      subAgentHandler: {},
      toolSurface,
      owner: {},
      hasPermissionChannel: false,
      eventEmitter: { emit: vi.fn() },
      history: { addMessage: vi.fn(), getHistory: () => [] },
      _filesCreatedBySubAgents: new Set<string>()
    };
    await runSpawnSubAgentsPhase(
      host as never,
      {
        role: "main",
        loopCtx: new LoopTurnContext(),
        abortSignal: new AbortController().signal
      } as never,
      [spawn]
    );

    const brief = await spawnTurns[0]?.buildParentBrief?.("Group the notes", []);
    expect(brief?.thinking).toEqual({ enable_thinking: true, reasoning_effort: "xhigh" });
  });
});
