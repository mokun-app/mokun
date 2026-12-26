import { readFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { PermissionPolicyEngine } from "../permissions/policy-engine.js";
import type { ProviderToolCall } from "../provider/openai-compatible-gateway.js";
import { ReplayTraceRecorder } from "./trace/trace-recorder.js";
import { AgentOrchestrator } from "./orchestrator/orchestrator.js";
import type { TurnPhase } from "./orchestrator/turn-state-machine.js";
import { makeTempDir } from "@mokun/core/test-support";

function contentChunk(content: string) {
  return { choices: [{ index: 0, delta: { content }, finish_reason: null }] };
}

function toolChunk(call: ProviderToolCall) {
  return {
    choices: [
      {
        index: 0,
        delta: {
          tool_calls: [
            {
              index: 0,
              id: call.id,
              type: "function",
              function: { name: call.function.name, arguments: call.function.arguments }
            }
          ]
        },
        finish_reason: null
      }
    ]
  };
}

function finishChunk() {
  return { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] };
}

function config(
  gateway: unknown,
  tools: Array<{ name: string; execute: (args: string) => Promise<string> }> = []
) {
  return {
    gateway: gateway as any,
    systemPrompt: "system",
    responseMode: "chat" as const,
    finalQaGateMode: "off" as const,
    tools,
    modelForRole: async (role: "main" | "subagent") => ({
      role,
      modelId: "test",
      source: "default" as const
    }),
    enable_thinking: false
  };
}

describe("AgentOrchestrator Phase-2 state spine", () => {
  it("records the complete no-tool lifecycle", async () => {
    const gateway = {
      async *streamChatCompletion() {
        yield contentChunk("A complete visible answer with enough detail to finish cleanly.");
        yield finishChunk();
      }
    };
    const orchestrator = new AgentOrchestrator(config(gateway));
    const phases: TurnPhase[] = [];
    orchestrator.on((event) => {
      if (event.type === "turn_phase") phases.push(event.phase);
    });
    await orchestrator.execute("answer", undefined, "main");
    expect(phases).toEqual([
      "submit",
      "assembling",
      "streaming",
      "interpreting",
      "policy",
      "completing",
      "completed"
    ]);
    expect(orchestrator.getTurnPhase()).toBe("completed");
  });

  it("suspends only while a real permission prompt is unresolved", async () => {
    let request = 0;
    const gateway = {
      async *streamChatCompletion() {
        request += 1;
        if (request === 1) {
          yield toolChunk({
            id: "shell-1",
            type: "function",
            function: { name: "shell_exec", arguments: '{"command":"npm test"}' }
          });
        } else {
          yield contentChunk("The command completed and the result is ready.");
        }
        yield finishChunk();
      }
    };
    const orchestrator = new AgentOrchestrator({
      ...config(gateway, [
        {
          name: "shell_exec",
          execute: async () => '{"status":"completed","exit_code":0,"stdout":"ok"}'
        }
      ]),
      permissionPolicy: new PermissionPolicyEngine([]),
      permissionController: {
        ask: async (_call, _reason, lifecycle) => {
          lifecycle?.suspend();
          await Promise.resolve();
          lifecycle?.resume();
          return true;
        }
      }
    });
    const phases: TurnPhase[] = [];
    orchestrator.on((event) => {
      if (event.type === "turn_phase") phases.push(event.phase);
    });
    await orchestrator.execute("run tests", undefined, "main");
    expect(phases).toContain("awaiting_permission");
    expect(phases).toContain("recording");
    expect(orchestrator.getTurnPhase()).toBe("completed");
  });

  it("writes recovery events into the replay trace", async () => {
    let request = 0;
    const gateway = {
      async *streamChatCompletion() {
        request += 1;
        if (request > 1) {
          yield contentChunk("The retry produced a complete visible answer.");
        }
        yield finishChunk();
      }
    };
    const root = await makeTempDir("mokun-spine-trace-");
    const tracePath = path.join(root, "trace.jsonl");
    const traceRecorder = new ReplayTraceRecorder(tracePath);
    const orchestrator = new AgentOrchestrator({
      ...config(gateway),
      traceRecorder
    });
    await orchestrator.execute("answer", undefined, "main");
    const events = (await readFile(tracePath, "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as { type: string; event?: { causeCode?: string } });
    expect(events).toContainEqual(
      expect.objectContaining({
        type: "recovery",
        event: expect.objectContaining({ causeCode: "empty_response" })
      })
    );
  });

  it("attributes prefix drift in the trace across turns (K1)", async () => {
    // `measurePrefixReuse` computed exactly the number T8 had to reconstruct by
    // hand — and had test callers only. A measurement nobody asks for cannot
    // inform anything, so the assemble phase now records it per turn.
    let request = 0;
    const gateway = {
      async *streamChatCompletion() {
        request += 1;
        if (request === 1) {
          yield toolChunk({
            id: "probe-1",
            type: "function",
            function: { name: "probe", arguments: "{}" }
          });
        } else {
          yield contentChunk("Done looking.");
        }
        yield finishChunk();
      }
    };
    const root = await makeTempDir("mokun-prefix-trace-");
    const tracePath = path.join(root, "trace.jsonl");
    const traceRecorder = new ReplayTraceRecorder(tracePath);
    const orchestrator = new AgentOrchestrator({
      ...config(gateway, [{ name: "probe", execute: async () => "probe result" }]),
      traceRecorder
    });
    await orchestrator.execute("look around", undefined, "main");
    const events = (await readFile(tracePath, "utf8"))
      .trim()
      .split("\n")
      .map(
        (line) => JSON.parse(line) as { type: string; turnClass?: string; reusePercent?: number }
      );
    const prefixRows = events.filter((event) => event.type === "prefix_stability");
    expect(prefixRows.length, "the second turn must be measured against the first").toBeGreaterThan(
      0
    );
    // The head (system + tools) survives, so reuse is real. Append-only tool
    // results must not be labeled HISTORY-REWRITE just because they dominate
    // the next-prompt percentage.
    expect(prefixRows[0]?.reusePercent ?? 0).toBeGreaterThan(0);
    expect(prefixRows[0]?.turnClass).toBe("normal");
  });
});
