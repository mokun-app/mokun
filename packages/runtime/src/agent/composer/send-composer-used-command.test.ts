import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { AgentController } from "../controller/agent-controller.js";
import { AgentStore } from "../store/agent-store.js";

function controllerNoting(used: string[]): AgentController {
  return new AgentController(new AgentStore({ activeModel: "test", providerHealth: "healthy" }), {
    gateway: {
      async *streamChatCompletion() {
        yield { choices: [{ index: 0, delta: { content: "Done." }, finish_reason: "stop" }] };
      }
    } as never,
    selectionStore: {
      getModelForRole: async (role: string) => ({ role, modelId: "test", source: "default" })
    } as never,
    workspaceRoot: makeTempDirSync("mokun-used-command-"),
    getWorkspaceSummary: () => "[MOKUN_CHAT_MODE]\nchat project",
    docsyncManager: {} as never,
    executeBuiltinTool: async () => "",
    noteCommandUsed: (id) => used.push(id)
  });
}

describe("a command the user runs", () => {
  it("is noted once it is sent, plain messages and unknown names are not", async () => {
    const used: string[] = [];
    const controller = controllerNoting(used);
    await controller.sendComposer("/plan a picnic");
    await controller.sendComposer("a picnic without a plan");
    await controller.sendComposer("/picnic tomorrow");
    await controller.sendComposer("/goal pack the basket");
    await controller.sendComposer("/compact");
    expect(used).toEqual(["plan", "goal", "compact"]);
  });
});
