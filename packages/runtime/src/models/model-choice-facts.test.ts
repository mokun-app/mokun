import { afterEach, describe, expect, it } from "vitest";

import { buildModelChoices } from "./model-choices.js";
import { modelChoiceFactsResolver } from "./model-choice-facts.js";
import { ModelDiscoveryService } from "./model-discovery-service.js";
import {
  getServingModelDescriptor,
  resetServingModelDescriptors
} from "./serving-model-registry.js";
import type { ProviderModel } from "../provider/openai-provider-types.js";
import type { ProviderGateway } from "../provider/provider-types.js";

const LMSTUDIO_URL = "http://127.0.0.1:41234/v1";
const OLLAMA_URL = "http://127.0.0.1:41235/v1";
const CUSTOM_URL = "http://127.0.0.1:41236/v1";
const HOSTED_URL = "https://api.example.test/v1";

afterEach(() => resetServingModelDescriptors());

/** LM Studio's native listing: one model in memory with 16,384 tokens, one on disk. */
const nativeListing = {
  models: [
    {
      key: "loaded-model",
      display_name: "Loaded Model 7B",
      max_context_length: 131_072,
      loaded_instances: [{ id: "inst-1", config: { context_length: 16_384 } }]
    },
    {
      key: "idle-model",
      display_name: "Idle Model 3B",
      max_context_length: 65_536,
      loaded_instances: []
    }
  ]
};

function gateway(baseUrl: string, models: ProviderModel[]) {
  return {
    getEndpointUrl: () => baseUrl,
    knownModelCatalog: () => ({ models, fetchedAt: Date.now(), live: true }),
    listModels: async () => models
  } as unknown as ProviderGateway;
}

describe("picker facts from the serving evidence", () => {
  it("reads LM Studio's loaded state and served window from its native listing", async () => {
    const lm = gateway(LMSTUDIO_URL, [{ id: "loaded-model" }, { id: "idle-model" }]);
    const service = new ModelDiscoveryService({
      resolveGateway: () => lm,
      defaultProvider: () => "lmstudio",
      fetchImpl: async (url) =>
        String(url).endsWith("/api/v1/models")
          ? new Response(JSON.stringify(nativeListing), { status: 200 })
          : new Response("{}", { status: 404 })
    });
    await service.discover({ provider: "lmstudio" });

    const facts = modelChoiceFactsResolver({
      endpointOf: () => LMSTUDIO_URL,
      listingFor: () => undefined,
      discoveredContextTokens: () => undefined,
      descriptorOf: getServingModelDescriptor,
      learnedContextTokens: () => undefined
    });
    expect(facts({ provider: "lmstudio", model: "loaded-model" })).toEqual({
      displayName: "Loaded Model 7B",
      contextTokens: 16_384,
      hosting: "local",
      loaded: true
    });
    // Not in memory: no served window to claim, only what the listing said.
    expect(facts({ provider: "lmstudio", model: "idle-model" })).toEqual({
      displayName: "Idle Model 3B",
      hosting: "local",
      loaded: false
    });
  });

  it("builds the payload of each provider kind in a stable key order", () => {
    const evidence = {
      endpointOf: (provider: string) =>
        ({ lmstudio: LMSTUDIO_URL, ollama: OLLAMA_URL, "custom:srv": CUSTOM_URL })[provider] ??
        HOSTED_URL,
      listingFor: (baseUrl: string) =>
        baseUrl === HOSTED_URL
          ? [{ id: "hosted-model", name: "Hosted Model", context_length: 200_000 }]
          : undefined,
      discoveredContextTokens: (baseUrl: string) =>
        baseUrl === OLLAMA_URL ? 32_768 : baseUrl === CUSTOM_URL ? 8_192 : undefined,
      descriptorOf: () => undefined,
      learnedContextTokens: (model: string) => (model === "custom-model" ? 4_096 : undefined)
    };
    const choices = buildModelChoices({
      enabled: [
        { provider: "ollama", model: "llama3:8b" },
        { provider: "custom:srv", model: "custom-model" },
        { provider: "hosted", model: "hosted-model" },
        { provider: "ollama", model: "gemma:2b" }
      ],
      seed: null,
      unavailable: [],
      providerLabel: (provider) => provider,
      facts: modelChoiceFactsResolver(evidence)
    });
    // Providers by first appearance, models in checked order inside each.
    expect(choices.map((choice) => choice.model)).toEqual([
      "llama3:8b",
      "gemma:2b",
      "custom-model",
      "hosted-model"
    ]);
    expect(choices.map((choice) => Object.keys(choice))).toEqual([
      ["provider", "providerLabel", "model", "contextTokens", "hosting"],
      ["provider", "providerLabel", "model", "contextTokens", "hosting"],
      ["provider", "providerLabel", "model", "contextTokens", "hosting"],
      ["provider", "providerLabel", "model", "displayName", "contextTokens", "hosting"]
    ]);
    expect(choices[0]).toMatchObject({ contextTokens: 32_768, hosting: "local" });
    // The window learned from a rejected request wins when it is smaller.
    expect(choices[2]).toMatchObject({ contextTokens: 4_096, hosting: "local" });
    expect(choices[3]).toMatchObject({
      displayName: "Hosted Model",
      contextTokens: 200_000,
      hosting: "hosted"
    });
    expect(choices[0]).not.toHaveProperty("loaded");
    expect(choices[0]).not.toHaveProperty("displayName");
  });

  it("claims nothing for a provider without an endpoint and never titles an id", () => {
    const [choice] = buildModelChoices({
      enabled: [{ provider: "gone", model: "some-model-id" }],
      seed: null,
      unavailable: [],
      providerLabel: () => "Gone",
      facts: modelChoiceFactsResolver({
        endpointOf: () => undefined,
        listingFor: () => undefined,
        discoveredContextTokens: () => undefined,
        descriptorOf: () => undefined,
        learnedContextTokens: () => undefined
      })
    });
    expect(choice).toEqual({ provider: "gone", providerLabel: "Gone", model: "some-model-id" });
  });
});
