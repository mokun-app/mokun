import { describe, expect, it, vi } from "vitest";

import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import { defaultTaskHarnessContext } from "../../task-harness/task-harness-types.js";
import { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import { perCallPipelineStep } from "./tool-call-per-call-guards.js";
import { filterRegularToolCalls, type ToolGuardSink } from "./tool-call-pre-guards.js";

function call(id: string, filePath: string): ProviderToolCall {
  return {
    id,
    type: "function",
    function: {
      name: "workspace_create",
      arguments: JSON.stringify({ path: filePath, content: "x" })
    }
  };
}

describe("parent loop per-call guards", () => {
  it("applies a verdict of the shared list and keeps the other calls", async () => {
    const recordGuardBlock = vi.fn();
    const sink: ToolGuardSink = {
      addToolMessage: vi.fn(),
      emitToolCall: vi.fn(),
      emitToolResult: vi.fn(),
      recordGuardBlock,
      addStructuredControl: vi.fn(),
      recordTurnFailed: vi.fn()
    };
    const result = await filterRegularToolCalls(
      {
        regularCalls: [call("outside", "/etc/mokun-outside.txt"), call("inside", "src/a.ts")],
        spawnCallCount: 0,
        role: "main",
        loopCtx: new LoopTurnContext({ taskHarness: defaultTaskHarnessContext() }),
        preferredEditFormat: "replace",
        workspaceRoot: "/tmp/mokun-parent-guards",
        sink
      },
      [perCallPipelineStep]
    );
    expect(result.regularCalls.map((entry) => entry.id)).toEqual(["inside"]);
    expect(recordGuardBlock).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: "outside" }),
      expect.stringContaining("[BLOCKED: outside_workspace]"),
      "path_boundary"
    );
  });
});
