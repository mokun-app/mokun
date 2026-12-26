import { beforeEach, describe, expect, it } from "vitest";

import { parseLmStudioServingModels } from "./local-serving-model-discovery.js";
import {
  capabilityIdentityFromDescriptor,
  getObservedServedModel,
  getServingModelDescriptor,
  observeServedModel,
  recordObservedServedModel,
  recordServingModelDescriptor,
  resetServingModelDescriptors,
  servingModelIdentityHints
} from "./serving-model-registry.js";
import {
  isVisionServingUnavailable,
  recordLearnedVisionServingUnavailable,
  resetLearnedVisionServingUnavailable
} from "./vision-serving-capability.js";

describe("serving model registry", () => {
  beforeEach(() => {
    resetServingModelDescriptors();
    resetLearnedVisionServingUnavailable();
  });

  it("scopes the same alias to its endpoint", () => {
    const first = parseLmStudioServingModels(
      { models: [{ key: "alias", architecture: "qwen", max_context_length: 32_768 }] },
      "alias"
    )!;
    const second = parseLmStudioServingModels(
      { models: [{ key: "alias", architecture: "gemma", max_context_length: 65_536 }] },
      "alias"
    )!;

    recordServingModelDescriptor("http://localhost:1234/v1", first);
    recordServingModelDescriptor("http://localhost:4321/v1", second);

    expect(getServingModelDescriptor("http://localhost:1234/v1", "alias")?.architecture.value).toBe(
      "qwen"
    );
    expect(getServingModelDescriptor("http://localhost:4321/v1", "alias")?.architecture.value).toBe(
      "gemma"
    );
  });

  it("lifts a learned vision denial when a newer descriptor reports vision for the model", () => {
    const url = "http://localhost:1234/v1";
    const identity = { provider: "local", endpointUrl: url };
    recordLearnedVisionServingUnavailable("alias", identity);
    const textOnly = parseLmStudioServingModels(
      { models: [{ key: "alias", capabilities: { vision: false } }] },
      "alias"
    )!;
    recordServingModelDescriptor(url, textOnly);
    expect(isVisionServingUnavailable("alias", identity)).toBe(true);

    const withVision = parseLmStudioServingModels(
      { models: [{ key: "alias", capabilities: { vision: true } }] },
      "alias"
    )!;
    recordServingModelDescriptor(url, withVision);
    expect(isVisionServingUnavailable("alias", identity)).toBe(false);
  });

  it("does not turn a sole loaded candidate into an alias identity", () => {
    const descriptor = parseLmStudioServingModels(
      { models: [{ key: "actual", loaded_instances: [{ id: "instance" }] }] },
      "unknown-alias"
    );
    expect(descriptor?.identity.status).toBe("active-candidate-conflict");
    expect(servingModelIdentityHints(descriptor)).toEqual([]);
  });

  it("adds concrete fingerprint boundaries to serving capability identity", () => {
    const descriptor = parseLmStudioServingModels(
      {
        models: [
          {
            key: "alias",
            loaded_instances: [{ id: "instance", config: { context_length: 32_768 } }]
          }
        ]
      },
      "alias"
    );
    const identity = capabilityIdentityFromDescriptor(descriptor, {
      provider: "lmstudio",
      endpointUrl: "http://localhost:1234/v1"
    });
    expect(identity.instanceFingerprint).toMatch(/^[a-f0-9]{64}$/);
  });
});

describe("observed served model", () => {
  beforeEach(resetServingModelDescriptors);

  async function drain(endpoint: string, chunks: Array<{ model?: string }>) {
    const seen: Array<{ model?: string }> = [];
    async function* source() {
      yield* chunks;
    }
    for await (const chunk of observeServedModel(endpoint, "my-coder", source())) seen.push(chunk);
    return seen;
  }

  it("remembers the model a hosted endpoint reports and passes every chunk through", async () => {
    const endpoint = "https://res.openai.azure.com/openai/v1";
    const chunks = [{ model: "gpt-5.4-2026-03-05" }, { model: "other" }, {}];
    expect(await drain(endpoint, chunks)).toEqual(chunks);
    expect(getObservedServedModel(endpoint, "my-coder")).toBe("gpt-5.4-2026-03-05");
    expect(getObservedServedModel("https://other.example.com/v1", "my-coder")).toBeUndefined();
  });

  it("never takes a self-hosted server's word for it", async () => {
    for (const endpoint of [
      "http://localhost:8080/v1",
      "http://192.168.1.20:1234/v1",
      "http://100.101.102.103:1235/v1"
    ]) {
      await drain(endpoint, [{ model: "gpt-3.5-turbo" }]);
      expect(getObservedServedModel(endpoint, "my-coder")).toBeUndefined();
    }
  });

  it("records nothing when the server echoes the requested id", () => {
    recordObservedServedModel("https://api.example.com/v1", "my-coder", "my-coder");
    expect(getObservedServedModel("https://api.example.com/v1", "my-coder")).toBeUndefined();
  });
});
