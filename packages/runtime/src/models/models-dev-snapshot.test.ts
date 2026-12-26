import { afterEach, describe, expect, it, vi } from "vitest";

import { PROVIDER_REGISTRY } from "./provider-registry.js";
import {
  MODELS_DEV_UNLISTED_PROVIDERS,
  getModelsDevModel,
  modelsDevProviderKey,
  resetModelsDevCatalogCache
} from "./models-dev-catalog.js";
import { parseModelsDevCatalog } from "./models-dev-record.js";
import { listedModel } from "./models-dev-model-list.js";
import snapshot from "./models-dev-snapshot.json" with { type: "json" };

afterEach(() => {
  resetModelsDevCatalogCache();
  vi.restoreAllMocks();
});

describe("bundled models.dev snapshot", () => {
  it("covers every hosted provider Mokun offers (regenerate: npm run models-dev:snapshot)", () => {
    const hosted = Object.values(PROVIDER_REGISTRY)
      .filter((meta) => !meta.isLocal && meta.id !== "custom")
      .filter((meta) => !MODELS_DEV_UNLISTED_PROVIDERS.has(meta.id))
      .map((meta) => modelsDevProviderKey(meta.id));
    expect(Object.keys(snapshot.providers).sort()).toEqual([...new Set(hosted)].sort());
  });

  it("is the offline fallback of the public catalog only", async () => {
    const offline = vi.fn().mockRejectedValue(new Error("offline"));
    const model = await getModelsDevModel("anthropic/claude-opus-5-5", { fetchImpl: offline });
    expect(model?.limits.context).toBeGreaterThan(100_000);
    expect(
      await getModelsDevModel("anthropic/claude-opus-5-5", {
        url: "https://catalog.example.test/api.json",
        fetchImpl: offline
      })
    ).toBeUndefined();
  });

  it("lists the models themselves for weights the user serves", () => {
    expect(listedModel(["Qwen4-35B-A3B-UD-Q4_K_M.gguf"])).toMatchObject({
      exact: true,
      model: { canonicalId: "alibaba/qwen4-35b-a3b", capabilities: { vision: true } }
    });
    const sampled = Object.values(snapshot.models).filter((row) => "sampling" in row);
    expect(sampled.length).toBeGreaterThan(0);
  });

  it("parses with the live parser", () => {
    expect(parseModelsDevCatalog(snapshot, "openai/gpt-5.4")?.limits.context).toBeGreaterThan(0);
  });
});
