import { describe, expect, it } from "vitest";

import type { ChatCompletionChunk } from "../../provider/openai-compatible-gateway.js";
import { streamSubAgentTurn } from "./sub-agent-executor-stream.js";
import { RunRecovery } from "../turn/run/recovery-engine.js";
import type { SubAgentRunSetup } from "./sub-agent-executor-turns.js";
import type { SubAgentConfig, SubAgentProgress } from "./types.js";

function chunk(
  toolCalls: Array<{ index: number; id?: string; name?: string; args?: string }>
): ChatCompletionChunk {
  return {
    choices: [
      {
        index: 0,
        delta: {
          tool_calls: toolCalls.map((call) => ({
            index: call.index,
            ...(call.id ? { id: call.id } : {}),
            function: {
              ...(call.name ? { name: call.name } : {}),
              ...(call.args !== undefined ? { arguments: call.args } : {})
            }
          }))
        }
      }
    ]
  } as unknown as ChatCompletionChunk;
}

async function streamTurn(chunks: ChatCompletionChunk[], cwd?: string) {
  const events: SubAgentProgress[] = [];
  const config = {
    ...(cwd ? { cwd } : {}),
    gateway: {
      streamChatCompletion: async function* () {
        for (const next of chunks) yield next;
      }
    }
  } as unknown as SubAgentConfig;
  const setup = {
    selectedModel: "m",
    enableThinking: false,
    modelProfile: { sampling: undefined },
    useStructuredToolMode: false,
    requestTools: undefined,
    servingClass: "hosted"
  } as unknown as SubAgentRunSetup;
  await streamSubAgentTurn(
    config,
    setup,
    { messages: [], maxTokens: 4_096 },
    new RunRecovery(),
    (e) => events.push(e)
  );
  return events;
}

const callsIn = (events: SubAgentProgress[]) =>
  events.filter((event) => event.kind === "tool_streaming");

describe("streamSubAgentTurn progress", () => {
  it("reports what the agent thinks and says as it grows", async () => {
    const delta = (part: object) =>
      ({ choices: [{ index: 0, delta: part }] }) as unknown as ChatCompletionChunk;
    const events = await streamTurn([
      delta({ reasoning_content: "The pier" }),
      delta({ reasoning_content: " is north." }),
      delta({ content: "Reading" })
    ]);
    expect(events).toEqual([
      { kind: "turn_started" },
      { kind: "text_streaming", reasoning: "The pier", content: "" },
      { kind: "text_streaming", reasoning: "The pier is north.", content: "" },
      { kind: "text_streaming", reasoning: "The pier is north.", content: "Reading" }
    ]);
  });

  it("reports each streaming call with the arguments so far, parallel calls apart", async () => {
    const events = await streamTurn(
      [
        chunk([{ index: 0, id: "a", name: "workspace_create", args: '{"path":"x.html",' }]),
        chunk([{ index: 1, id: "b", name: "workspace_create", args: '{"path":"y.html"' }]),
        chunk([{ index: 0, args: '"content":"<p>' }])
      ],
      "/work/tree"
    );
    expect(callsIn(events)).toEqual([
      {
        kind: "tool_streaming",
        toolCallId: "a",
        toolName: "workspace_create",
        argumentsJson: '{"path":"x.html",',
        cwd: "/work/tree"
      },
      {
        kind: "tool_streaming",
        toolCallId: "b",
        toolName: "workspace_create",
        argumentsJson: '{"path":"y.html"',
        cwd: "/work/tree"
      },
      {
        kind: "tool_streaming",
        toolCallId: "a",
        toolName: "workspace_create",
        argumentsJson: '{"path":"x.html","content":"<p>',
        cwd: "/work/tree"
      }
    ]);
  });

  it("reports nothing for a call without a name or for a chunk that grew no arguments", async () => {
    const events = await streamTurn([
      chunk([{ index: 0, id: "a", args: "{" }]),
      chunk([{ index: 0, name: "workspace_read", args: "" }]),
      chunk([{ index: 0, args: "" }])
    ]);
    expect(callsIn(events)).toEqual([
      expect.objectContaining({ toolCallId: "a", toolName: "workspace_read", argumentsJson: "{" })
    ]);
    expect(events[0]).not.toHaveProperty("cwd");
  });
});
