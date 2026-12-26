/**
 * A sub-agent in a dry run reports the files it previewed. The parent is not
 * told they are missing, and books none of them as written.
 */
import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { createDryRunMiddleware, type DryRunSession } from "../agent-runs/dry-run.js";
import { AgentEventEmitter } from "../events.js";
import type { ToolDescriptor } from "../sub-agent/types.js";
import type { ToolMiddleware } from "../tool-middleware.js";
import { SubAgentHandler } from "./sub-agent-handler.js";
import { SubAgentResultCompactor } from "./sub-agent-results.js";
import { processSubAgentSpawnTurn } from "./sub-agent-spawn-turn.js";

const REPORT =
  'Done.\n```sub_agent_result\n{"status":"completed","summary":"made","files_changed":["src/a.ts"]}\n```';

const spawn: ProviderToolCall = {
  id: "spawn-1",
  type: "function",
  function: {
    name: "spawn_subagent",
    arguments: JSON.stringify({ prompt: "Create src/a.ts", agent_type: "general" })
  }
};

/** A sub-agent that creates the file (or only says so) and then reports it. */
async function delegate(write: boolean, middlewares: ToolMiddleware[]) {
  const workspaceRoot = makeTempDirSync("sub-agent-previewed-");
  let requests = 0;
  const gateway = {
    async *streamChatCompletion() {
      const delta =
        requests++ === 0 && write
          ? {
              tool_calls: [
                {
                  index: 0,
                  id: "call-1",
                  type: "function",
                  function: {
                    name: "workspace_create",
                    arguments: '{"path":"src/a.ts","content":"x"}'
                  }
                }
              ]
            }
          : { content: REPORT };
      yield { choices: [{ index: 0, delta, finish_reason: null }] };
      yield { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] };
    }
  };
  const tools: ToolDescriptor[] = [
    {
      name: "workspace_create",
      description: "create",
      parameters: {},
      execute: async () => "ran"
    }
  ];
  const handler = new SubAgentHandler(
    "parent",
    new AgentEventEmitter(),
    gateway as never,
    async () => ({ role: "subagent", modelId: "qwen3-coder-30b-a3b", source: "default" }),
    tools,
    workspaceRoot,
    undefined,
    undefined,
    undefined,
    middlewares
  );
  const results: string[] = [];
  const booked = new Map<string, string>();
  await processSubAgentSpawnTurn({
    orchestratorId: "parent",
    workspaceRoot,
    role: "main",
    abortSignal: new AbortController().signal,
    spawnCalls: [spawn],
    eventEmitter: { emit: () => undefined } as never,
    history: {
      addMessage: (message: { content?: string }) => results.push(message.content ?? ""),
      getSummary: async () => ""
    } as never,
    subAgentHandler: handler,
    subAgentResultCompactor: new SubAgentResultCompactor(),
    filesCreatedBySubAgents: new Set<string>(),
    filesModifiedThisSession: booked,
    getHistory: () => []
  });
  return { result: results.join("\n"), booked: [...booked.keys()] };
}

const session: DryRunSession = {
  workspaceRoot: "/tmp/preview",
  grants: [],
  mcpServerIdOf: () => undefined,
  askMcp: async () => "skip",
  onCall: () => {}
};

describe("a file a sub-agent reports", () => {
  it("is not reported missing when its dry run previewed it", async () => {
    const { result, booked } = await delegate(true, [createDryRunMiddleware(() => session)]);
    expect(result).toContain('"class":"claimed_files_previewed"');
    expect(result).not.toContain("claimed_files_missing");
    expect(result).not.toContain("respawn_for_missing_files");
    expect(booked).toEqual([]);
  });

  it("is still reported missing when nothing was written outside a dry run", async () => {
    const { result, booked } = await delegate(false, []);
    expect(result).toContain('"class":"claimed_files_missing"');
    expect(result).not.toContain("claimed_files_previewed");
    expect(booked).toEqual([]);
  });
});
