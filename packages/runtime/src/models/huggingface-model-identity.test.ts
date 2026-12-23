import { afterEach, describe, expect, it } from "vitest";

import {
  parseHuggingFaceModelPayload,
  parseHuggingFaceSearchPayload,
  primeHuggingFaceModel,
  resetHuggingFaceModelCache
} from "./huggingface-model-identity.js";
import { resolveModelRuntimeProfile } from "./model-runtime-profile.js";

afterEach(() => {
  resetHuggingFaceModelCache();
});

describe("Hugging Face model identity", () => {
  it("reads a hub model id and context length", () => {
    const card = parseHuggingFaceModelPayload({
      id: "Qwen/Qwen3.6-35B-A3B",
      config: { model_type: "qwen3_5_moe", max_position_embeddings: 262144 }
    });
    expect(card).toEqual({
      id: "Qwen/Qwen3.6-35B-A3B",
      modelType: "qwen3_5_moe",
      contextTokens: 262144
    });
  });

  it("reads the window of a repo from its config.json and what it was made from", async () => {
    const answers: Record<string, unknown> = {
      "https://huggingface.co/api/models/lab/Sample-9B": {
        id: "lab/Sample-9B",
        pipeline_tag: "image-text-to-text",
        tags: ["base_model:lab/Sample-9B-Base", "base_model:finetune:lab/Sample-9B-Base", "en"]
      },
      "https://huggingface.co/lab/Sample-9B/resolve/main/config.json": {
        text_config: { max_position_embeddings: 131_072 }
      }
    };
    const fetchImpl = (async (url: string) =>
      new Response(JSON.stringify(answers[url]))) as unknown as typeof fetch;
    // A file below the repo names the same weights.
    expect(await primeHuggingFaceModel("lab/Sample-9B/Sample-9B-Q8_0.gguf", fetchImpl)).toEqual({
      id: "lab/Sample-9B",
      contextTokens: 131_072,
      baseModels: ["lab/Sample-9B-Base"],
      vision: true
    });
  });

  it("accepts a search row only when one repo name matches the query", () => {
    expect(
      parseHuggingFaceSearchPayload("Qwen3.6-35B-A3B", [
        { id: "Qwen/Qwen3.6-35B-A3B", config: { max_position_embeddings: 262144 } },
        { id: "someone/other-model" }
      ])?.id
    ).toBe("Qwen/Qwen3.6-35B-A3B");
    expect(
      parseHuggingFaceSearchPayload("qwen-e2e", [{ id: "Qwen/Qwen3.6-35B-A3B" }])
    ).toBeUndefined();
    expect(
      parseHuggingFaceSearchPayload("Qwen3.6-35B-A3B", [
        { id: "Qwen/Qwen3.6-35B-A3B" },
        { id: "other/Qwen3.6-35B-A3B" }
      ])
    ).toBeUndefined();
  });

  it("a cached exact hub id inherits the catalog row on the next resolve", async () => {
    const fetchImpl = (async (url: string) => {
      expect(String(url)).toContain("/api/models/Qwen/Qwen3.6-35B-A3B");
      return {
        ok: true,
        json: async () => ({
          id: "Qwen/Qwen3.6-35B-A3B",
          config: { max_position_embeddings: 262144 }
        })
      };
    }) as unknown as typeof fetch;

    const card = await primeHuggingFaceModel("Qwen/Qwen3.6-35B-A3B", fetchImpl);
    expect(card?.id).toBe("Qwen/Qwen3.6-35B-A3B");
    const profile = resolveModelRuntimeProfile("Qwen/Qwen3.6-35B-A3B");
    expect(profile.label).toBe("Qwen3.6-35B-A3B");
    expect(profile.toolLoopMaxTokens).toBe(65_536);
    expect(profile.preferredEditFormat).toBe("replace");
  });

  it("does not bind an alias to the first search hit", async () => {
    const fetchImpl = (async () => {
      return {
        ok: true,
        json: async () => [
          { id: "Qwen/Qwen3.6-35B-A3B", config: { max_position_embeddings: 262144 } }
        ]
      };
    }) as unknown as typeof fetch;

    expect(await primeHuggingFaceModel("qwen-e2e", fetchImpl)).toBeUndefined();
    expect(resolveModelRuntimeProfile("qwen-e2e").label).toBe("qwen-e2e");
  });
});
