import { afterEach, describe, expect, it, vi } from "vitest";

import { resetModelsDevCatalogCache } from "./models-dev-catalog.js";
import { listedModel, refreshModelList } from "./models-dev-model-list.js";

vi.mock("./models-dev-snapshot.json", () => ({
  default: {
    providers: {},
    models: {
      "lab/sample-9b": {
        modalities: { input: ["text"] },
        limit: { context: 200_000 },
        weights: [{ url: "https://huggingface.co/lab/Sample-9B-Instruct" }],
        sampling: { temperature: 0.7 }
      },
      "lab/sample-9b-coder": {
        modalities: { input: ["text", "image"] },
        limit: { context: 100_000 },
        sampling: { temperature: 0.2 }
      },
      "lab/other-2-latest": { limit: { context: 40_000 } }
    }
  }
}));

const nameOf = (...ids: string[]) => listedModel(ids)?.model.canonicalId;

afterEach(() => resetModelsDevCatalogCache());

describe("models.dev model list", () => {
  it("finds a model by file name, by the repo of its weights and by its full name", () => {
    expect(nameOf("Sample-9B-Q8_0.gguf")).toBe("lab/sample-9b");
    expect(nameOf("lab/Sample-9B-Instruct")).toBe("lab/sample-9b");
    expect(nameOf("other-2-latest")).toBe("lab/other-2-latest");
  });

  it("carries the published sampling and says when a model reads no images", () => {
    const listed = listedModel(["sample-9b"]);
    expect(listed).toMatchObject({ exact: true, model: { sampling: { temperature: 0.7 } } });
    expect(listed?.model.capabilities.vision).toBe(false);
  });

  it("takes the longest listed name a fine-tune starts with", () => {
    expect(nameOf("sample-9b-coder-mytune-Q8_0.gguf")).toBe("lab/sample-9b-coder");
    expect(listedModel(["sample-9b-coder-mytune"])?.exact).toBe(false);
    expect(listedModel(["sample-10b"])).toBeUndefined();
    expect(listedModel(["sample"])).toBeUndefined();
  });

  it("claims for a shortened name only what every model it can mean has", () => {
    const shared = listedModel(["sample:9"])?.model;
    expect(shared?.limits.context).toBe(100_000);
    expect(shared?.capabilities.vision).toBe(false);
    expect(shared?.sampling).toBeUndefined();
  });

  it("knows a newer model once the live list was read, and keeps the bundled sampling", async () => {
    expect(listedModel(["Newer-4B-Q4_K_M.gguf"])).toBeUndefined();
    const live = {
      "lab/newer-4b": { limit: { context: 50_000 } },
      "lab/sample-9b": { limit: { context: 210_000 } }
    };
    await refreshModelList({ fetchImpl: async () => new Response(JSON.stringify(live)) });
    expect(listedModel(["Newer-4B-Q4_K_M.gguf"])?.model.limits.context).toBe(50_000);
    expect(listedModel(["sample-9b"])?.model).toMatchObject({
      limits: { context: 210_000 },
      sampling: { temperature: 0.7 }
    });
  });
});
