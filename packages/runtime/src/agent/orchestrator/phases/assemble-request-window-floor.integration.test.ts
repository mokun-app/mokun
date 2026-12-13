import { describe, expect, it } from "vitest";

import { AgentOrchestrator } from "../../orchestrator.js";
import { ContextWindowTooSmallError } from "../../../provider/openai-error-mapping.js";
import type { ProviderGateway } from "../../../provider/provider-types.js";
import { contentChunk, finishChunk } from "../../loop-scenarios/scripted-gateway.js";
import { makeTempDir } from "@mokun/core/test-support";

async function orchestratorOn(window: number, requests: unknown[]) {
  const gateway = {
    async *streamChatCompletion(request: unknown) {
      requests.push(request);
      yield contentChunk("hello");
      yield finishChunk("stop");
    }
  };
  return new AgentOrchestrator({
    workspaceRoot: await makeTempDir("mokun-window-floor-"),
    gateway: gateway as unknown as ProviderGateway,
    systemPrompt: "You are a careful assistant. ".repeat(900),
    maxTurns: 2,
    modelForRole: async (role: string) => ({
      role,
      modelId: "qwen3.6-35b-a3b",
      source: "default" as const
    }),
    enable_thinking: false,
    finalQaGateMode: "off" as const,
    getServedContextTokens: () => window,
    getMaxPromptTokens: () => Math.floor(window * 0.9),
    tools: []
  } as never);
}

describe("first send on a window smaller than the fixed request", () => {
  it("fails as its own kind before the provider is called or any recovery is spent", async () => {
    const requests: unknown[] = [];
    const orchestrator = await orchestratorOn(4_096, requests);
    const failure = await orchestrator.execute("hi", undefined, "main").catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(ContextWindowTooSmallError);
    expect((failure as ContextWindowTooSmallError).windowTokens).toBe(4_096);
    expect(requests).toHaveLength(0);
  }, 30_000);

  it("sends normally when the window holds the same request", async () => {
    const requests: unknown[] = [];
    const orchestrator = await orchestratorOn(65_536, requests);
    await orchestrator.execute("hi", undefined, "main");
    expect(requests.length).toBeGreaterThan(0);
  }, 30_000);
});
