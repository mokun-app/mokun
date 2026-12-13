import { describe, expect, it } from "vitest";

import { parseProviderModelContextWindow } from "./context-window-discovery.js";
import { listingBody, listingFacts, type ListingRow } from "./model-listing-facts.js";
import { parseDeclaredReasoningLevels } from "./lmstudio-reasoning-capabilities.js";

/** One row per listing dialect the probes read, with bulk the probes ignore. */
const RAW_ROWS = [
  {
    id: "vllm/model-a",
    object: "model",
    max_model_len: 131072,
    reasoning_efforts: ["none", "low", "high"],
    default_reasoning_effort: "low",
    reasoning_effort_aliases: { medium: "high", bogus: 3 },
    description: "x".repeat(300),
    pricing: { prompt: "0.1" }
  },
  {
    id: "router/model-b",
    context_length: 200000,
    top_provider: { context_length: 128000, max_completion_tokens: 4096 },
    architecture: { modality: "text->text" }
  },
  { id: "ollama-like", model_info: { "llama.context_length": 8192, "general.name": "x" } },
  { id: "llama-cpp", aliases: ["alias-c", 4], meta: { n_ctx: 32768, n_ctx_train: 1000000 } },
  { id: "keyed", key: "key-d", name: "name-d", context_window: "65536", context_size: 4 }
];

describe("listingFacts", () => {
  it("keeps only the keys the probe parsers read", () => {
    expect(listingFacts(RAW_ROWS[0])).toEqual({
      id: "vllm/model-a",
      max_model_len: 131072,
      default_reasoning_effort: "low",
      reasoning_efforts: ["none", "low", "high"],
      reasoning_effort_aliases: { medium: "high" }
    });
    expect(listingFacts(RAW_ROWS[2])).toEqual({
      id: "ollama-like",
      model_info: { "llama.context_length": 8192 }
    });
    expect(listingFacts(RAW_ROWS[3])).toEqual({
      id: "llama-cpp",
      aliases: ["alias-c"],
      meta: { n_ctx: 32768 }
    });
  });

  it("rejects rows without a string id", () => {
    expect(listingFacts({ key: "only-key" })).toBeNull();
    expect(listingFacts({ id: "" })).toBeNull();
    expect(listingFacts(null)).toBeNull();
  });

  it("parses to what the full row parsed to, for context windows and reasoning levels", () => {
    const reduced = RAW_ROWS.map((row) => listingFacts(row)!);
    for (const row of RAW_ROWS) {
      for (const id of [row.id, "key-d", "name-d", "alias-c"]) {
        expect(parseProviderModelContextWindow({ data: reduced }, id)).toEqual(
          parseProviderModelContextWindow({ data: RAW_ROWS }, id)
        );
      }
    }
    RAW_ROWS.forEach((row, index) => {
      expect(parseDeclaredReasoningLevels(reduced[index])).toEqual(
        parseDeclaredReasoningLevels(row)
      );
    });
  });
});

describe("listingBody", () => {
  const rows = [{ id: "m1" }] as ListingRow[];

  it("hands over the held rows only when they name the model", () => {
    expect(listingBody(() => rows, "https://a.test/v1", "m1")).toEqual({ data: rows });
    expect(listingBody(() => rows, "https://a.test/v1", "other")).toBeUndefined();
    expect(listingBody(() => undefined, "https://a.test/v1", "m1")).toBeUndefined();
    expect(listingBody(undefined, "https://a.test/v1", "m1")).toBeUndefined();
  });
});
