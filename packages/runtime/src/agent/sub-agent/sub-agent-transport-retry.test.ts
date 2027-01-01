import { describe, expect, it } from "vitest";

import type { ChatCompletionChunk } from "../../provider/openai-compatible-gateway.js";
import { ProviderNetworkError, ProviderStreamError } from "../../provider/openai-error-mapping.js";
import { createSubAgentSession, runSubAgentSession } from "./sub-agent-executor.js";
import type { SubAgentConfig, ToolDescriptor } from "./types.js";

/** A stream that breaks off mid-answer costs a sub-agent the partial turn, not the run. */
function toolHeader(name: string, args: string): ChatCompletionChunk {
  return {
    choices: [
      {
        index: 0,
        delta: {
          tool_calls: [
            { index: 0, id: "call_1", type: "function", function: { name, arguments: args } }
          ]
        } as never,
        finish_reason: null
      }
    ]
  };
}

const content = (text: string): ChatCompletionChunk => ({
  choices: [{ index: 0, delta: { content: text }, finish_reason: null }]
});
const finish: ChatCompletionChunk = { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] };

function config(gateway: unknown, tools: ToolDescriptor[]): SubAgentConfig {
  return {
    parentId: "parent",
    goal: "Create index.html",
    contextFiles: [],
    agentType: "general",
    parentTools: tools,
    gateway: gateway as never,
    modelForRole: async () => ({
      role: "subagent",
      modelId: "qwen3-coder-30b-a3b",
      source: "default"
    }),
    maxTurns: 10
  };
}

const REPORT =
  'Done.\n```sub_agent_result\n{"status":"completed","summary":"done","files_changed":["index.html"],"tests_run":[],"risks":[],"next_steps":[]}\n```';

function createTool(executed: string[]): ToolDescriptor {
  return {
    name: "workspace_create",
    description: "create file",
    parameters: {
      type: "object",
      properties: { path: { type: "string" }, content: { type: "string" } }
    },
    execute: async (raw: string) => {
      executed.push(raw);
      return JSON.stringify({ success: true, path: "index.html", bytes: 1 });
    }
  };
}

describe("sub-agent — the provider's stream breaks off", () => {
  it.each([
    ["a dropped connection", () => new ProviderNetworkError("Stream connection lost")],
    ["an error inside the stream", () => new ProviderStreamError("upstream interrupted")]
  ])("asks the turn again after %s and runs only the complete call", async (_, failure) => {
    const requests: unknown[] = [];
    const executed: string[] = [];
    const gateway = {
      async *streamChatCompletion(request: { messages: unknown[] }) {
        requests.push(structuredClone(request.messages));
        if (requests.length === 1) {
          yield toolHeader("workspace_create", '{"path":"index.html"');
          throw failure();
        }
        if (requests.length === 2) {
          yield toolHeader("workspace_create", '{"path":"index.html","content":"x"}');
        } else {
          yield content(REPORT);
        }
        yield finish;
      }
    };
    const session = createSubAgentSession(config(gateway, [createTool(executed)]));
    const result = await runSubAgentSession(session);
    expect(result.output).not.toContain("<error>");
    expect(executed).toEqual(['{"path":"index.html","content":"x"}']);
    expect(requests[1]).toEqual(requests[0]);
  });

  it("gives up once the budget is spent", async () => {
    let requests = 0;
    const gateway = {
      async *streamChatCompletion() {
        requests += 1;
        yield content("Starting");
        throw new ProviderNetworkError("Stream connection lost");
      }
    };
    const result = await runSubAgentSession(createSubAgentSession(config(gateway, [])));
    expect(requests).toBe(3);
    expect(result.output).toContain("Stream connection lost");
  });

  it("does not ask again when the request is at fault", async () => {
    let requests = 0;
    const gateway = {
      async *streamChatCompletion() {
        requests += 1;
        yield content("Starting");
        throw new ProviderStreamError("Prompt refused", { code: "invalid_prompt" });
      }
    };
    await runSubAgentSession(createSubAgentSession(config(gateway, [])));
    expect(requests).toBe(1);
  });
});
