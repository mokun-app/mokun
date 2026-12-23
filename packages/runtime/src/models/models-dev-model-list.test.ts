import { afterEach, describe, expect, it, vi } from "vitest";

import { cachedModelsDevModel, resetModelsDevCatalogCache } from "./models-dev-catalog.js";
import {
  primeBundledModel,
  primeListedAncestor,
  primeListedModel
} from "./models-dev-model-list.js";

vi.mock("./models-dev-snapshot.json", () => ({
  default: {
    providers: {},
    models: {
      "lab/sample-9b": {
        modalities: { input: ["text"] },
        limit: { context: 200_000 },
        weights: [{ url: "https://huggingface.co/lab/Sample-9B-Instruct" }]
      },
      "lab/sample-9b-coder": { limit: { context: 100_000 } }
    }
  }
}));

const served = { modelId: "my-alias", provider: "llamacpp" };

afterEach(() => resetModelsDevCatalogCache());

describe("models.dev model list", () => {
  it("finds a model by file name and by the repo of its weights", () => {
    expect(primeBundledModel(served, ["Sample-9B-Q8_0.gguf"])?.canonicalId).toBe("lab/sample-9b");
    expect(primeBundledModel(served, ["lab/Sample-9B-Instruct"])?.canonicalId).toBe(
      "lab/sample-9b"
    );
  });

  it("keeps the record under the served id and says when a model reads no images", () => {
    primeBundledModel(served, ["sample-9b"]);
    const record = cachedModelsDevModel("my-alias", "llamacpp");
    expect(record?.limits.context).toBe(200_000);
    expect(record?.capabilities.vision).toBe(false);
  });

  it("asks the live list only for a model this build does not know", async () => {
    const fetchImpl = vi.fn(
      async () => new Response(JSON.stringify({ "lab/newer-4b": { limit: { context: 50_000 } } }))
    );
    await primeListedModel(served, ["sample-9b"], { fetchImpl });
    expect(fetchImpl).not.toHaveBeenCalled();
    const newer = await primeListedModel(served, ["Newer-4B-Q4_K_M.gguf"], { fetchImpl });
    expect(newer?.limits.context).toBe(50_000);
  });

  it("takes the longest listed name a fine-tune starts with", () => {
    expect(primeListedAncestor(served, ["sample-9b-coder-mytune-Q8_0.gguf"])?.canonicalId).toBe(
      "lab/sample-9b-coder"
    );
    expect(primeListedAncestor(served, ["sample-9bis"])).toBeUndefined();
  });
});
