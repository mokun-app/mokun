import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { rmSync } from "node:fs";

import { makeTempDirSync } from "@mokun/core/test-support";
import type { ChatCompletionChunk } from "../../../provider/openai-compatible-gateway.js";
import type { ProviderGateway } from "../../../provider/provider-types.js";
import { resetModelsDevCatalogCache } from "../../../models/models-dev-catalog.js";
import { AgentOrchestrator } from "../../orchestrator.js";

vi.mock("../../../models/models-dev-snapshot.json", () => ({ default: undefined }));

const WORKSPACE_ROOT = makeTempDirSync("mokun-turn-surface-");
afterAll(() => rmSync(WORKSPACE_ROOT, { recursive: true, force: true }));
afterEach(() => {
  vi.unstubAllGlobals();
  resetModelsDevCatalogCache();
});

const catalog = {
  acme: {
    models: {
      "sight-one": {
        id: "sight-one",
        modalities: { input: ["text", "image"], output: ["text"] },
        limit: { context: 200_000 }
      },
      "blind-one": {
        id: "blind-one",
        modalities: { input: ["text"], output: ["text"] },
        limit: { context: 200_000 }
      }
    }
  }
};

function hostedGateway(): ProviderGateway {
  return {
    getProviderIdentity: () => "acme",
    getEndpointUrl: () => "https://api.acme.test/v1",
    async *streamChatCompletion() {
      yield {
        choices: [{ index: 0, delta: { content: "All done here." }, finish_reason: null }]
      } as ChatCompletionChunk;
      yield { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] } as ChatCompletionChunk;
    }
  } as unknown as ProviderGateway;
}

async function surfaceAfterTurn(modelId: string) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(catalog)))
  );
  const orchestrator = new AgentOrchestrator({
    workspaceRoot: WORKSPACE_ROOT,
    finalQaGateMode: "off",
    gateway: hostedGateway(),
    systemPrompt: "system",
    tools: [],
    subAgentTools: [],
    maxTurns: 4,
    modelForRole: async (role) => ({ role, modelId, source: "default" }),
    responseMode: "code",
    enable_thinking: false
  });
  await orchestrator.execute("say hello", undefined, "main");
  return orchestrator.getWarmTurnSurface();
}

describe("live turn surface: images accepted", () => {
  it("reads vision from the serving-aware profile, not the bare catalog row", async () => {
    expect((await surfaceAfterTurn("sight-one"))?.imagesAccepted).toBe(true);
  });

  it("is false for a hosted model the provider catalog lists as text-only", async () => {
    expect((await surfaceAfterTurn("blind-one"))?.imagesAccepted).toBe(false);
  });
});
