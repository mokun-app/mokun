import { afterAll, describe, expect, it } from "vitest";
import { rmSync } from "node:fs";

import { makeTempDirSync } from "@mokun/core/test-support";
import type { ChatCompletionChunk } from "../../../provider/openai-compatible-gateway.js";
import type { ProviderGateway } from "../../../models/provider-types.js";
import { AgentOrchestrator } from "../orchestrator.js";
import type { LoopTurnContext } from "../loop-turn/loop-turn-context.js";

const WORKSPACE_ROOT = makeTempDirSync("mokun-aborted-batch-");
afterAll(() => rmSync(WORKSPACE_ROOT, { recursive: true, force: true }));

function createCall(index: number, path: string) {
  return {
    index,
    id: `create-${index}`,
    function: {
      name: "workspace_create",
      arguments: JSON.stringify({ path, content: `contents of ${path}` })
    }
  };
}

function chunk(delta: Record<string, unknown>, finish: string | null): ChatCompletionChunk {
  return { choices: [{ index: 0, delta, finish_reason: finish }] } as ChatCompletionChunk;
}

describe("cancel in the middle of a tool batch", () => {
  it("books the call that ran and answers the one that did not", async () => {
    let loopCtx: LoopTurnContext | undefined;
    const createTool = {
      name: "workspace_create",
      description: "create a file",
      execute: async () => {
        loopCtx = (orchestrator as unknown as { run: { activeLoopCtx?: LoopTurnContext } }).run
          .activeLoopCtx;
        return "Created file";
      }
    };
    const gateway = {
      async *streamChatCompletion() {
        yield chunk(
          { tool_calls: [createCall(0, "first.txt"), createCall(1, "second.txt")] },
          null
        );
        yield chunk({}, "stop");
      }
    };
    const orchestrator = new AgentOrchestrator({
      workspaceRoot: WORKSPACE_ROOT,
      finalQaGateMode: "off",
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [createTool],
      subAgentTools: [createTool],
      maxTurns: 4,
      modelForRole: async (role) => ({ role, modelId: "main-model", source: "default" }),
      responseMode: "code",
      enable_thinking: false
    });

    // The cancel lands between the two calls: the first has finished, the second has not started.
    orchestrator.on((event) => {
      if (event.type === "tool_result" && event.toolCallId === "create-0") orchestrator.cancel();
    });

    await orchestrator.execute("create two files", undefined, "main");

    const history = orchestrator.getHistory();
    const toolRows = history.filter((message) => message.role === "tool");
    expect(toolRows.map((message) => message.tool_call_id)).toEqual(["create-0", "create-1"]);
    expect(String(toolRows[0]?.content)).toContain("Created file");
    expect(String(toolRows[1]?.content)).toContain("not run");
    expect([...(loopCtx?.files.filesModifiedThisSession.keys() ?? [])]).toEqual(["first.txt"]);
  }, 30_000);
});
