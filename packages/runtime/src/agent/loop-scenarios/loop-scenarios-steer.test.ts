import { describe, expect, it } from "vitest";

import { AgentOrchestrator } from "../orchestrator/orchestrator.js";
import { makeTempDir } from "@mokun/core/test-support";
import { ScriptedGateway } from "./scripted-gateway.js";

const PROFILES = [
  { name: "weakLocal", modelId: "qwen3.6-35b-a3b" },
  { name: "frontier", modelId: "gpt-oss-120b" }
] as const;

describe.each(PROFILES)("steer injection ($name)", (profile) => {
  it("a steered user message reaches the next request after the tool results", async () => {
    const workspaceRoot = await makeTempDir("mokun-steer-");
    const pending = ["Actually use port 4000 instead."];
    const gateway = new ScriptedGateway([
      { toolCalls: [{ name: "lookup", arguments: { q: "port" }, id: "call_1" }] },
      { content: "Switched to port 4000 as you asked." }
    ]);
    const orchestrator = new AgentOrchestrator({
      systemPrompt: "system",
      maxTurns: 6,
      gateway,
      workspaceRoot,
      modelForRole: async (role: string) => ({
        role,
        modelId: profile.modelId,
        source: "default" as const
      }),
      responseMode: "code" as const,
      enable_thinking: false,
      finalQaGateMode: "off" as const,
      tools: [{ name: "lookup", description: "lookup", execute: async () => "port 3000" }],
      takeSteerMessages: () => pending.splice(0)
    } as never);

    await orchestrator.execute("Start the dev server", undefined, "main");

    // Turn 1 already drains the steer (it was queued before the run): it sits
    // after the submit message. Turn 2 must still carry it, after the tool result.
    const second = gateway.requests[1]!.messages;
    const steerIndex = second.findIndex(
      (message) => message.role === "user" && message.content === "Actually use port 4000 instead."
    );
    expect(steerIndex).toBeGreaterThan(-1);
    expect(pending).toEqual([]);
    const occurrences = second.filter(
      (message) => message.content === "Actually use port 4000 instead."
    ).length;
    expect(occurrences).toBe(1);
  });

  it("a message steered mid-run lands after the previous tool result", async () => {
    const workspaceRoot = await makeTempDir("mokun-steer-mid-");
    const pending: string[] = [];
    const gateway = new ScriptedGateway([
      {
        toolCalls: [{ name: "lookup", arguments: { q: "port" }, id: "call_1" }],
        afterStream: () => pending.push("Stop — use port 4000.")
      },
      { content: "Using port 4000." }
    ]);
    const orchestrator = new AgentOrchestrator({
      systemPrompt: "system",
      maxTurns: 6,
      gateway,
      workspaceRoot,
      modelForRole: async (role: string) => ({
        role,
        modelId: profile.modelId,
        source: "default" as const
      }),
      responseMode: "code" as const,
      enable_thinking: false,
      finalQaGateMode: "off" as const,
      tools: [{ name: "lookup", description: "lookup", execute: async () => "port 3000" }],
      takeSteerMessages: () => pending.splice(0)
    } as never);

    await orchestrator.execute("Start the dev server", undefined, "main");

    const second = gateway.requests[1]!.messages;
    const toolIndex = second.findIndex((message) => message.role === "tool");
    const steerIndex = second.findIndex(
      (message) => message.role === "user" && message.content === "Stop — use port 4000."
    );
    expect(toolIndex).toBeGreaterThan(-1);
    expect(steerIndex).toBeGreaterThan(toolIndex);
  });

  it("a message steered in during the final answer continues the run below it", async () => {
    const workspaceRoot = await makeTempDir("mokun-steer-final-");
    const pending: string[] = [];
    const gateway = new ScriptedGateway([
      {
        content: "The server runs on port 3000.",
        afterStream: () => pending.push("Use port 4000 instead.")
      },
      { content: "Switched to port 4000." }
    ]);
    const orchestrator = new AgentOrchestrator({
      systemPrompt: "system",
      maxTurns: 6,
      gateway,
      workspaceRoot,
      modelForRole: async (role: string) => ({
        role,
        modelId: profile.modelId,
        source: "default" as const
      }),
      responseMode: "code" as const,
      enable_thinking: false,
      finalQaGateMode: "off" as const,
      tools: [{ name: "lookup", description: "lookup", execute: async () => "port 3000" }],
      takeSteerMessages: () => pending.splice(0),
      hasSteerMessages: () => pending.length > 0
    } as never);

    await orchestrator.execute("Which port does the server use?", undefined, "main");

    // The same run continued: the answer stays, the steer follows it.
    expect(gateway.requests).toHaveLength(2);
    const second = gateway.requests[1]!.messages;
    const answerIndex = second.findIndex(
      (message) =>
        message.role === "assistant" && message.content === "The server runs on port 3000."
    );
    const steerIndex = second.findIndex(
      (message) => message.role === "user" && message.content === "Use port 4000 instead."
    );
    expect(answerIndex).toBeGreaterThan(-1);
    expect(steerIndex).toBeGreaterThan(answerIndex);
    expect(pending).toEqual([]);
  });
});
