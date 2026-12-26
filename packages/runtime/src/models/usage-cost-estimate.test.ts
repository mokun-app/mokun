import { afterEach, describe, expect, it, vi } from "vitest";

import {
  summarizeUsageLedger,
  type UsageLedgerEvent
} from "../agent/turn/provider-limits/usage-ledger.js";
import { primeModelsDevModel, resetModelsDevCatalogCache } from "./models-dev-catalog.js";
import { parseModelsDevCatalog } from "./models-dev-record.js";
import { estimateUsageCostUsd, withEstimatedCost } from "./usage-cost-estimate.js";

const catalog = {
  openrouter: {
    models: {
      "acme/coder": {
        id: "acme/coder",
        cost: { input: 2, output: 8, cache_read: 0.5, cache_write: 2.5 }
      }
    }
  }
};

afterEach(() => resetModelsDevCatalogCache());

describe("USD cost estimate (D15)", () => {
  it("reads models.dev list prices", () => {
    expect(parseModelsDevCatalog(catalog, "openrouter/acme/coder")?.cost).toEqual({
      input: 2,
      output: 8,
      cacheRead: 0.5,
      cacheWrite: 2.5
    });
  });

  it("prices uncached input, cached input and output per million tokens", () => {
    const usd = estimateUsageCostUsd(
      { promptTokens: 1_000_000, cachedTokens: 400_000, completionTokens: 100_000 },
      { input: 2, output: 8, cacheRead: 0.5 }
    );
    expect(usd).toBeCloseTo(0.6 * 2 + 0.4 * 0.5 + 0.1 * 8, 10);
    expect(estimateUsageCostUsd({ promptTokens: 10 }, { input: 2, output: 8 })).toBeUndefined();
    expect(
      estimateUsageCostUsd({ promptTokens: 10, completionTokens: 1 }, undefined)
    ).toBeUndefined();
  });

  it("prices Anthropic-normalized usage: cache reads and writes carved out of the total prompt", async () => {
    const { normalizeProviderUsage } = await import("../provider/provider-usage.js");
    // Anthropic: input_tokens is only the uncached tail.
    const usage = normalizeProviderUsage(
      {
        input_tokens: 100_000,
        cache_read_input_tokens: 800_000,
        cache_creation_input_tokens: 100_000,
        output_tokens: 50_000
      },
      "anthropic_messages"
    );
    expect(usage).toMatchObject({
      promptTokens: 1_000_000,
      cachedTokens: 800_000,
      cacheWriteTokens: 100_000,
      completionTokens: 50_000
    });
    const price = { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 };
    expect(estimateUsageCostUsd(usage, price)).toBeCloseTo(
      0.1 * 3 + 0.8 * 0.3 + 0.1 * 3.75 + 0.05 * 15,
      10
    );
    // No catalog write rate → the input rate, never free.
    expect(estimateUsageCostUsd(usage, { input: 3, output: 15, cacheRead: 0.3 })).toBeCloseTo(
      0.1 * 3 + 0.8 * 0.3 + 0.1 * 3 + 0.05 * 15,
      10
    );
  });

  it("prices OpenAI-normalized usage: cached tokens are a subset of prompt_tokens", async () => {
    const { normalizeProviderUsage } = await import("../provider/provider-usage.js");
    const usage = normalizeProviderUsage(
      {
        prompt_tokens: 1_000_000,
        completion_tokens: 100_000,
        prompt_tokens_details: { cached_tokens: 400_000 }
      },
      "openai_chat"
    );
    expect(usage).toEqual({
      promptTokens: 1_000_000,
      completionTokens: 100_000,
      cachedTokens: 400_000
    });
    expect(estimateUsageCostUsd(usage, { input: 2, output: 8, cacheRead: 0.5 })).toBeCloseTo(
      0.6 * 2 + 0.4 * 0.5 + 0.1 * 8,
      10
    );
  });

  it("keeps the provider's cost, estimates a hosted turn, never prices a local one", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify(catalog), { status: 200 }));
    await primeModelsDevModel("acme/coder", "openrouter", {
      url: "https://models.dev/api.json",
      fetchImpl
    });
    const usage = { promptTokens: 1000, completionTokens: 1000 };
    const hosted = {
      model: "acme/coder",
      provider: "openrouter",
      endpointUrl: "https://openrouter.ai/api/v1"
    };

    expect(withEstimatedCost({ ...usage, costUsd: 0.5 }, hosted)).toEqual({
      ...usage,
      costUsd: 0.5
    });
    const estimated = withEstimatedCost(usage, hosted);
    expect(estimated.costEstimated).toBe(true);
    expect(estimated.costUsd).toBeCloseTo((1000 * 2 + 1000 * 8) / 1_000_000, 10);
    expect(
      withEstimatedCost(usage, { model: "acme/coder", endpointUrl: "http://127.0.0.1:1234/v1" })
    ).toEqual(usage);
  });

  it("marks a session total that contains an estimate", () => {
    const base = { kind: "usage" as const, sessionId: "s", submitId: "a", turn: 1, at: 0 };
    const events: UsageLedgerEvent[] = [
      { ...base, promptTokens: 1, completionTokens: 1, costUsd: 0.1 },
      { ...base, turn: 2, promptTokens: 1, completionTokens: 1, costUsd: 0.2, costEstimated: true }
    ];
    const view = summarizeUsageLedger(events, "a");
    expect(view.session.costUsd).toBeCloseTo(0.3, 10);
    expect(view.session.costEstimated).toBe(true);
  });
});
