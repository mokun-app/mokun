import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import type { ChatCompletionChunk } from "../../provider/openai-compatible-gateway.js";
import { PermissionPolicyEngine } from "../../permissions/policy-engine.js";
import { AgentController } from "./agent-controller.js";
import { AgentStore } from "../store/agent-store.js";

type Delta = NonNullable<ChatCompletionChunk["choices"][number]["delta"]>;

const chunk = (
  delta: Delta,
  finish_reason: "stop" | "tool_calls" | null = null
): ChatCompletionChunk => ({ choices: [{ index: 0, delta, finish_reason }] });

const call = (id: string, name: string, args: unknown): Delta => ({
  tool_calls: [{ index: 0, id, function: { name, arguments: JSON.stringify(args) } }]
});

const edit = (id: string) =>
  call(id, "workspace_replace", {
    path: "tides.ts",
    old_string: "export const tides = 1;",
    new_string: "export const tides = 2;"
  });

/** A code chat in plan mode whose model answers each request with the next entry of `replies`. */
function plannedChat(replies: Delta[]) {
  const workspaceRoot = makeTempDirSync("mokun-controller-plan-");
  writeFileSync(join(workspaceRoot, "tides.ts"), "export const tides = 1;\n");
  const requests: string[] = [];
  const store = new AgentStore({ activeModel: "test", providerHealth: "healthy" });
  store.setState((prev) => ({ ...prev, approvalMode: "plan" }));
  const controller = new AgentController(store, {
    gateway: {
      async *streamChatCompletion(request: { messages: unknown[] }) {
        const reply = replies[Math.min(requests.length, replies.length - 1)]!;
        requests.push(JSON.stringify(request.messages));
        yield chunk(reply);
        yield chunk({}, reply.tool_calls ? "tool_calls" : "stop");
      }
    } as never,
    selectionStore: {
      getModelForRole: async (role: string) => ({ role, modelId: "test", source: "default" })
    } as never,
    workspaceRoot,
    getWorkspaceSummary: () => "harbour project",
    docsyncManager: {} as never,
    executeBuiltinTool: async () => "OK: done",
    permissionPolicy: new PermissionPolicyEngine([]),
    permissionController: {} as never,
    getPermissionAskContext: () => ({
      osSandboxActive: false,
      shellAutoApprove: false,
      allowedCommands: [],
      approvalMode: store.getState().approvalMode ?? "ask"
    })
  });
  return { store, controller, requests };
}

describe("AgentController in plan mode", () => {
  it("offers the plan for approval after an edit the mode refused", async () => {
    const plan = "1. Set the tide table to two entries in tides.ts.\n2. Run the tests.";
    const { store, controller, requests } = plannedChat([
      call("todo", "update_todo_list", {
        todos: [{ content: "Extend the tide table", status: "pending" }]
      }),
      edit("first"),
      { content: plan },
      edit("second"),
      { content: `Nothing changed yet.\n\n${plan}` }
    ]);
    await controller.sendComposer("Plan a longer tide table");
    expect(requests).toHaveLength(3);
    expect(store.getState().messages.at(-1)).toMatchObject({
      role: "assistant",
      text: plan,
      planApproval: true
    });
  });

  it("offers the steps the plan put on the task list, until the plan is changed without them", async () => {
    const todos = ["Extend the tide table", "Draw it"].map((content) => ({
      content,
      status: "pending"
    }));
    const { store, controller } = plannedChat([
      call("todo", "update_todo_list", { todos }),
      { content: "1. Extend the tide table.\n2. Draw it." },
      { content: "1. Extend the tide table, and nothing else." }
    ]);
    await controller.sendComposer("Plan a longer tide table");
    const steps = store.getState().messages.at(-1)!.planSteps!;
    expect(steps.map((step) => step.title)).toEqual(["Extend the tide table", "Draw it"]);
    await controller.sendComposer("Only the table");
    const last = store.getState().messages.at(-1)!;
    expect(last.planApproval).toBe(true);
    expect(last).not.toHaveProperty("planSteps");
    expect(store.getState().messages.filter((message) => message.planSteps)).toEqual([]);
  });

  it("states the mode with every message while it lasts, and not after it", async () => {
    const { store, controller, requests } = plannedChat([{ content: "1. Draw the tide table." }]);
    const stated = () => requests.at(-1)!.split("[PLAN MODE]").length - 1;
    await controller.sendComposer("Plan a tide table");
    expect(stated()).toBe(1);
    await controller.sendComposer("Use two columns");
    expect(stated()).toBe(2);
    store.setState((prev) => ({ ...prev, approvalMode: "accept-edits" }));
    await controller.sendComposer("Explain the columns");
    expect(stated()).toBe(2);
  });
});
