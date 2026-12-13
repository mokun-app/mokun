import { describe, expect, it } from "vitest";

import type { ChatCompletionChunk } from "../../provider/openai-compatible-gateway.js";
import { createSubAgentSession, runSubAgentSession } from "./sub-agent-executor.js";
import type { SubAgentConfig, ToolDescriptor } from "./types.js";

/**
 * A call the output limit cut open (`finish_reason: "length"`) never runs in a
 * sub-agent either. JSON repair would close it and run it with narrowed input.
 * The next request carries the main loop's notice: the call did not run, send
 * it in parts.
 */
function toolCall(id: string, name: string, args: string, index = 0): ChatCompletionChunk {
  return {
    choices: [
      {
        index: 0,
        delta: {
          tool_calls: [{ index, id, type: "function", function: { name, arguments: args } }]
        } as never,
        finish_reason: null
      }
    ]
  };
}

const content = (text: string): ChatCompletionChunk => ({
  choices: [{ index: 0, delta: { content: text }, finish_reason: null }]
});
const finish = (reason: "stop" | "length"): ChatCompletionChunk => ({
  choices: [{ index: 0, delta: {}, finish_reason: reason }]
});

const COMPLETE = { title: "Bericht", blocks: [{ type: "heading", text: "Einleitung" }] };

describe("sub-agent — a tool call cut at the output limit", () => {
  it("does not run the cut call and tells the retry to send it in parts", async () => {
    const requests: Array<{ messages: Array<{ content?: unknown }> }> = [];
    const executed: string[] = [];
    const gateway = {
      async *streamChatCompletion(request: { messages: Array<{ content?: unknown }> }) {
        requests.push(structuredClone(request));
        if (requests.length === 1) {
          yield toolCall(
            "call_cut",
            "create_document",
            '{"title":"Bericht","theme":{"font":"Helvetica"}'
          );
          yield finish("length");
          return;
        }
        if (requests.length === 2) {
          yield toolCall("call_ok", "create_document", JSON.stringify(COMPLETE));
          yield finish("stop");
          return;
        }
        yield content(
          'Done.\n```sub_agent_result\n{"status":"completed","summary":"done","files_changed":[],"tests_run":[],"risks":[],"next_steps":[]}\n```'
        );
        yield finish("stop");
      }
    };
    const tools: ToolDescriptor[] = [
      {
        name: "create_document",
        description: "Create a Word document from blocks.",
        parameters: {
          type: "object",
          properties: {
            mode: { type: "string", enum: ["create", "append", "patch"] },
            title: { type: "string" },
            path: { type: "string" },
            blocks: { type: "array", items: { type: "object" } }
          }
        },
        execute: async (raw: string) => {
          executed.push(raw);
          return JSON.stringify({ success: true, path: "artifacts/documents/Bericht.docx" });
        }
      }
    ];
    const config: SubAgentConfig = {
      parentId: "parent",
      goal: "Write the report as a Word document",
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

    await runSubAgentSession(createSubAgentSession(config));

    expect(executed.map((raw) => JSON.parse(raw))).toEqual([COMPLETE]);
    const retryText = requests[1]!.messages
      .map((message) => String(message.content ?? ""))
      .join("\n");
    expect(retryText).toContain(
      "Your `create_document` call was cut off before its arguments were complete, so it did not run"
    );
    expect(retryText).toContain('then `create_document` with mode "append"');
    expect(retryText).toContain("The cut `create_document` call did not run");
  });
});
