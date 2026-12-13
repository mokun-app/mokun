import { afterAll, describe, expect, it } from "vitest";
import { rmSync } from "node:fs";

import { makeTempDirSync } from "@mokun/core/test-support";
import type { ChatCompletionChunk } from "../../../provider/openai-compatible-gateway.js";
import type { ProviderGateway } from "../../../provider/provider-types.js";
import { AgentOrchestrator } from "../../orchestrator.js";
import { chunkCarriesOutput } from "./stream-turn-provider.js";

const WORKSPACE_ROOT = makeTempDirSync("mokun-provider-trace-");
afterAll(() => rmSync(WORKSPACE_ROOT, { recursive: true, force: true }));

function chunk(delta: Record<string, unknown>, finish: string | null = null): ChatCompletionChunk {
  return { choices: [{ index: 0, delta, finish_reason: finish }] } as ChatCompletionChunk;
}

const QUEUE_MS = 120;

/** A host that opens the stream at once with a bare role chunk, then waits before the first token. */
function queuedGateway(): ProviderGateway {
  return {
    async *streamChatCompletion() {
      yield chunk({ role: "assistant" });
      await new Promise((resolve) => setTimeout(resolve, QUEUE_MS));
      yield chunk({ content: "Light frost this morning, dry and sunny later." });
      await new Promise((resolve) => setTimeout(resolve, 30));
      yield chunk({}, "stop");
    }
  } as unknown as ProviderGateway;
}

describe("provider_finish trace", () => {
  it("tells output from role, usage and finish chunks", () => {
    expect(chunkCarriesOutput(chunk({ role: "assistant" }))).toBe(false);
    expect(chunkCarriesOutput(chunk({ content: "" }))).toBe(false);
    expect(chunkCarriesOutput(chunk({ tool_calls: [] }, "stop"))).toBe(false);
    expect(chunkCarriesOutput({ choices: [] } as unknown as ChatCompletionChunk)).toBe(false);
    expect(chunkCarriesOutput(chunk({ reasoning_content: "checking" }))).toBe(true);
    expect(
      chunkCarriesOutput(chunk({ tool_calls: [{ index: 0, function: { name: "web_fetch" } }] }))
    ).toBe(true);
  });

  it("records the wait until the first output apart from the whole request", async () => {
    const events: Array<Record<string, unknown>> = [];
    const orchestrator = new AgentOrchestrator({
      workspaceRoot: WORKSPACE_ROOT,
      finalQaGateMode: "off",
      gateway: queuedGateway(),
      systemPrompt: "system",
      tools: [],
      maxTurns: 4,
      modelForRole: async (role) => ({ role, modelId: "main-model", source: "default" }),
      responseMode: "chat",
      enable_thinking: false,
      traceRecorder: { record: (event: never) => void events.push(event) } as never
    });

    await orchestrator.execute("How is the weather in Lindenfeld today?", undefined, "main");

    const finish = events.find((event) => event.type === "provider_finish");
    expect(finish).toBeDefined();
    const firstOutputMs = finish!.firstOutputMs as number;
    expect(firstOutputMs).toBeGreaterThanOrEqual(QUEUE_MS - 10);
    expect(firstOutputMs).toBeLessThan(finish!.durationMs as number);
  }, 30_000);
});
