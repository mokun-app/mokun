import { describe, expect, it } from "vitest";

import type { ChatCompletionChunk } from "../../provider/openai-compatible-gateway.js";
import { ProviderStreamError } from "../../provider/openai-error-mapping.js";
import { createSubAgentSession, runSubAgentSession } from "./sub-agent-executor.js";
import type { SubAgentConfig, ToolDescriptor } from "./types.js";

/**
 * A provider that parses the model's tool-call markup can refuse the sub-agent's
 * own output mid-stream (`invalid_model_output`). Like the main loop, the
 * sub-agent drops the partial turn, never runs the part of the call that
 * streamed, and re-asks on a small budget instead of failing the run.
 */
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

const refusal = () =>
  new ProviderStreamError("model repeated tool parameter path in a call of workspace_create", {
    code: "invalid_model_output",
    type: "server_error"
  });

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

describe("sub-agent — provider refuses the model's output", () => {
  it("re-asks in structured form and runs only the complete call", async () => {
    const requests: Array<{ messages: Array<{ content?: unknown }> }> = [];
    const executed: string[] = [];
    const gateway = {
      async *streamChatCompletion(request: { messages: Array<{ content?: unknown }> }) {
        requests.push(structuredClone(request));
        if (requests.length === 1) {
          yield toolHeader("workspace_create", '{"path":"index.html"');
          throw refusal();
        }
        if (requests.length === 2) {
          yield toolHeader(
            "workspace_create",
            JSON.stringify({ path: "index.html", content: "<!doctype html>" })
          );
          yield finish;
          return;
        }
        yield content(
          'Created index.html.\n```sub_agent_result\n{"status":"completed","summary":"done","files_changed":["index.html"],"tests_run":[],"risks":[],"next_steps":[]}\n```'
        );
        yield finish;
      }
    };
    const tools: ToolDescriptor[] = [
      {
        name: "workspace_create",
        description: "create file",
        parameters: {
          type: "object",
          properties: { path: { type: "string" }, content: { type: "string" } }
        },
        execute: async (raw: string) => {
          executed.push(raw);
          return JSON.stringify({ success: true, path: "index.html", bytes: 15 });
        }
      }
    ];

    const result = await runSubAgentSession(createSubAgentSession(config(gateway, tools)));

    expect(result.output).not.toContain("<error>");
    expect(executed.map((raw) => JSON.parse(raw))).toEqual([
      { path: "index.html", content: "<!doctype html>" }
    ]);
    const retryText = requests[1]!.messages
      .map((message) => String(message.content ?? ""))
      .join("\n");
    expect(retryText).toContain(
      "The provider rejected your last tool call (workspace_create) as invalid output"
    );
  });

  it("stops re-asking after a small budget and reports the provider error", async () => {
    let requests = 0;
    const gateway = {
      async *streamChatCompletion() {
        requests += 1;
        yield toolHeader("workspace_create", '{"path":"index.html"');
        throw refusal();
      }
    };
    const result = await runSubAgentSession(createSubAgentSession(config(gateway, [])));
    expect(requests).toBe(5);
    expect(result.output).toContain("<error>");
    expect(result.output).toContain("model repeated tool parameter path");
  });
});
