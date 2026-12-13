import { afterEach, describe, expect, it, vi } from "vitest";

import { ContextWindowCache } from "./context-window-cache.js";
import {
  applyDiscoveredContextCeiling,
  fetchContextWindow,
  parseOllamaModelfileNumCtx,
  parseProviderModelContextWindow,
  DEFAULT_MAX_CONTEXT_TOKENS
} from "./context-window-discovery.js";
import {
  contextWindowResolveOptions,
  promptWindowTokens,
  resolveContextWindow
} from "./context-window-resolve.js";
import { listingFacts } from "./model-listing-facts.js";
import { primeModelsDevModel, resetModelsDevCatalogCache } from "./models-dev-catalog.js";
import {
  getServingModelDescriptor,
  resetServingModelDescriptors
} from "./serving-model-registry.js";

/** Fresh Response per call — a Response body is single-use (AGENTS.md). */
function jsonResponder(byUrl: Record<string, unknown>) {
  return vi.fn(async (url: string, _init?: unknown) => {
    const match = Object.keys(byUrl).find((candidate) => url.endsWith(candidate));
    if (!match) return { ok: false, json: async () => ({}) };
    return { ok: true, json: async () => byUrl[match] };
  });
}

describe("other provider context metadata", () => {
  it("reads vLLM/OpenAI-compatible max_model_len", () => {
    expect(
      parseProviderModelContextWindow({ data: [{ id: "qwen", max_model_len: 131_072 }] }, "qwen")
    ).toEqual({ contextTokens: 131_072, source: "provider-model" });
  });

  it("reads llama.cpp /v1/models meta.n_ctx (loaded window, not n_ctx_train)", () => {
    const body = {
      object: "list",
      data: [
        {
          id: "/models/Qwen3.6-35B-A3B-Q8_0.gguf",
          aliases: ["/models/Qwen3.6-35B-A3B-Q8_0.gguf"],
          object: "model",
          owned_by: "llamacpp",
          meta: {
            n_ctx: 104_192,
            n_ctx_train: 262_144,
            n_embd: 2048
          }
        }
      ]
    };
    expect(parseProviderModelContextWindow(body, "/models/Qwen3.6-35B-A3B-Q8_0.gguf")).toEqual({
      contextTokens: 104_192,
      source: "provider-model"
    });
    expect(parseProviderModelContextWindow(body, "other")).toEqual({
      contextTokens: 104_192,
      source: "provider-model"
    });
  });

  it("does not borrow the only listed model's window for a different id", () => {
    const body = { data: [{ id: "hosted-small", context_length: 8_192 }] };
    expect(parseProviderModelContextWindow(body, "hosted-large")).toBeUndefined();
    expect(parseProviderModelContextWindow(body, "hosted-small")).toEqual({
      contextTokens: 8_192,
      source: "provider-model"
    });
  });
});

/** The window a local server's native routes yield, read through the one serving descriptor. */
async function discover(byUrl: Record<string, unknown>, baseUrl: string, modelId: string) {
  resetServingModelDescriptors();
  return fetchContextWindow(baseUrl, modelId, { fetchImpl: jsonResponder(byUrl) });
}

describe("native context metadata through the serving descriptor", () => {
  const lmStudio = "http://localhost:1234/v1";

  it("LM Studio: the loaded window beats the advertised maximum", async () => {
    const body = {
      data: [{ id: "qwen", max_context_length: 262_144, loaded_context_length: 104_000 }]
    };
    expect(await discover({ "/api/v1/models": body }, lmStudio, "qwen")).toEqual({
      contextTokens: 104_000,
      source: "lmstudio-loaded"
    });
  });

  it("LM Studio: the loaded instance config is the loaded window", async () => {
    const body = {
      models: [
        {
          key: "qwen",
          max_context_length: 262_144,
          loaded_instances: [{ id: "qwen", config: { context_length: 104_192 } }]
        }
      ]
    };
    expect(await discover({ "/api/v1/models": body }, lmStudio, "qwen")).toEqual({
      contextTokens: 104_192,
      source: "lmstudio-loaded"
    });
  });

  it("LM Studio: an unloaded model reports its advertised maximum", async () => {
    const body = { models: [{ key: "gemma", max_context_length: 131_072 }] };
    expect(await discover({ "/api/v1/models": body }, lmStudio, "gemma")).toEqual({
      contextTokens: 131_072,
      source: "lmstudio-max"
    });
  });

  it("LM Studio: implausible values are no window", async () => {
    const body = { data: [{ id: "target", loaded_context_length: 12 }] };
    expect(await discover({ "/api/v1/models": body }, lmStudio, "target")).toBeUndefined();
  });

  it("llama.cpp: reads n_ctx top-level and under default_generation_settings", async () => {
    const llama = "http://localhost:8080/v1";
    expect(await discover({ "/props": { n_ctx: 104_000 } }, llama, "m")).toEqual({
      contextTokens: 104_000,
      source: "llama-cpp-props"
    });
    expect(
      await discover({ "/props": { default_generation_settings: { n_ctx: 65_536 } } }, llama, "m")
    ).toEqual({ contextTokens: 65_536, source: "llama-cpp-props" });
    expect(await discover({ "/props": { n_ctx: "not-a-number" } }, llama, "m")).toBeUndefined();
  });

  it("Ollama: reads the model_info context length", async () => {
    const result = await discover(
      { "/api/show": { model_info: { "qwen.context_length": 65_536 } } },
      "http://localhost:11434/v1",
      "qwen"
    );
    expect(result?.contextTokens).toBe(65_536);
  });
});

describe("applyDiscoveredContextCeiling", () => {
  it("narrows a setting that overshoots the served window", () => {
    expect(
      applyDiscoveredContextCeiling(122_880, { contextTokens: 104_000, source: "lmstudio-loaded" })
    ).toBe(104_000);
  });

  it("never widens a deliberately small setting", () => {
    expect(
      applyDiscoveredContextCeiling(32_768, { contextTokens: 262_144, source: "lmstudio-max" })
    ).toBe(32_768);
  });

  it("passes the setting through when discovery found nothing", () => {
    expect(applyDiscoveredContextCeiling(122_880, undefined)).toBe(122_880);
  });

  it("uses discovery in auto mode and the manual value when auto mode is off", () => {
    const discovered = { contextTokens: 104_192, source: "llama-cpp-props" as const };
    expect(resolveContextWindow(32_768, discovered)).toEqual({
      tokens: 104_192,
      source: "discovered"
    });
    expect(resolveContextWindow(32_768, discovered, false)).toEqual({
      tokens: 32_768,
      source: "manual"
    });
  });

  it("caps at DEFAULT_MAX_CONTEXT_TOKENS when autoDetect is on but discovery is pending", () => {
    // User set 106496 but the server only has 104192 — before discovery
    // completes the budget must not exceed DEFAULT_MAX_CONTEXT_TOKENS (65536).
    // Without this cap, compaction sleeps until 102k while the slot is 104k.
    expect(resolveContextWindow(106_496, undefined, true)).toEqual({
      tokens: 65_536,
      source: "assumed"
    });
    // A setting below the default is kept — the cap only narrows.
    expect(resolveContextWindow(32_768, undefined, true).tokens).toBe(32_768);
    // Manual mode bypasses the cap entirely.
    expect(resolveContextWindow(106_496, undefined, false).tokens).toBe(106_496);
  });

  it("does not clamp hosted discovery-pending to the llama.cpp 65_536 floor", () => {
    expect(
      resolveContextWindow(106_496, undefined, true, {
        providerUrl: "https://openrouter.ai/api/v1"
      })
    ).toEqual({ tokens: 106_496, source: "assumed" });
    expect(
      resolveContextWindow(65_536, undefined, true, {
        providerUrl: "https://openrouter.ai/api/v1",
        profileMaxContextTokens: 200_000
      })
    ).toEqual({ tokens: 200_000, source: "profile" });
  });

  it("plans a hosted model for its catalog window whatever the disabled fixed setting says", () => {
    // The fixed limit sized for a local server (larger or smaller) does not
    // apply while the window matches the model automatically.
    for (const configured of [32_768, 172_032]) {
      expect(
        resolveContextWindow(configured, undefined, true, {
          providerUrl: "https://api.anthropic.com",
          provider: "anthropic",
          profileMaxContextTokens: 1_000_000
        })
      ).toEqual({ tokens: 1_000_000, source: "profile" });
    }
    // A known window below the default is evidence too.
    expect(
      resolveContextWindow(DEFAULT_MAX_CONTEXT_TOKENS, undefined, true, {
        providerUrl: "https://openrouter.ai/api/v1",
        profileMaxContextTokens: 32_768
      })
    ).toEqual({ tokens: 32_768, source: "profile" });
    // Manual mode keeps the fixed limit.
    expect(
      resolveContextWindow(172_032, undefined, false, {
        providerUrl: "https://api.anthropic.com",
        profileMaxContextTokens: 1_000_000
      })
    ).toEqual({ tokens: 172_032, source: "manual" });
  });

  it("does not call an unknown model's default profile window catalog evidence", () => {
    expect(
      resolveContextWindow(DEFAULT_MAX_CONTEXT_TOKENS, undefined, true, {
        providerUrl: "https://example.ai/v1",
        profileMaxContextTokens: DEFAULT_MAX_CONTEXT_TOKENS
      })
    ).toEqual({ tokens: DEFAULT_MAX_CONTEXT_TOKENS, source: "assumed" });
  });

  it("still clamps loopback discovery-pending to DEFAULT_MAX_CONTEXT_TOKENS", () => {
    expect(
      resolveContextWindow(106_496, undefined, true, {
        providerUrl: "http://localhost:1234/v1"
      })
    ).toEqual({ tokens: 65_536, source: "assumed" });
  });
});

describe("fetchContextWindow", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetServingModelDescriptors();
  });

  it("records rich LM Studio metadata in the endpoint-scoped serving registry", async () => {
    const fetchImpl = jsonResponder({
      "/api/v0/models": {
        models: [
          {
            key: "alias",
            architecture: "qwen35",
            capabilities: { vision: true, trained_for_tool_use: true },
            loaded_instances: [{ id: "instance", config: { context_length: 32_768 } }]
          }
        ]
      }
    });
    await fetchContextWindow("http://localhost:1234/v1", "alias", { fetchImpl });

    const descriptor = getServingModelDescriptor("http://localhost:1234/v1", "alias");
    expect(descriptor?.architecture.value).toBe("qwen35");
    expect(descriptor?.capabilities.toolUse.value).toBe(true);
    expect(descriptor?.activeInstanceId.value).toBe("instance");
  });

  it("records but does not canonically equate a sole loaded model with an unknown alias", async () => {
    const fetchImpl = jsonResponder({
      "/api/v0/models": {
        models: [
          {
            key: "actual-model",
            loaded_instances: [{ id: "instance", config: { context_length: 16_384 } }]
          }
        ]
      }
    });
    await expect(
      fetchContextWindow("http://localhost:1234/v1", "unknown-alias", { fetchImpl })
    ).resolves.toEqual({ contextTokens: 16_384, source: "lmstudio-loaded" });
    expect(
      getServingModelDescriptor("http://localhost:1234/v1", "unknown-alias")?.identity.status
    ).toBe("active-candidate-conflict");
  });

  it("reads llama.cpp /v1/models meta.n_ctx before probing /props", async () => {
    const fetchImpl = jsonResponder({
      "/v1/models": {
        data: [{ id: "qwen.gguf", meta: { n_ctx: 104_192, n_ctx_train: 262_144 } }]
      }
    });
    await expect(
      fetchContextWindow("http://localhost:1234/v1", "qwen.gguf", { fetchImpl })
    ).resolves.toEqual({ contextTokens: 104_192, source: "provider-model" });
  });

  it("falls back to llama.cpp /props when LM Studio does not answer", async () => {
    const fetchImpl = jsonResponder({ "/props": { n_ctx: 104_000 } });
    const result = await fetchContextWindow("http://localhost:8080/v1", "any-model", {
      fetchImpl
    });
    expect(result).toEqual({ contextTokens: 104_000, source: "llama-cpp-props" });
  });

  it("reads a vLLM model limit before probing llama.cpp props", async () => {
    const fetchImpl = jsonResponder({
      "/v1/models": { data: [{ id: "qwen", max_model_len: 131_072 }] }
    });
    await expect(
      fetchContextWindow("http://localhost:8080/v1", "qwen", { fetchImpl })
    ).resolves.toEqual({ contextTokens: 131_072, source: "provider-model" });
  });

  it("reads Ollama model metadata through /api/show", async () => {
    const fetchImpl = jsonResponder({
      "/api/show": { model_info: { "qwen.context_length": 32_768 } }
    });
    await expect(
      fetchContextWindow("http://localhost:11434/v1", "qwen", { fetchImpl })
    ).resolves.toEqual({ contextTokens: 32_768, source: "ollama-planned" });
    expect(fetchImpl.mock.calls.at(-1)?.[1]).toMatchObject({ method: "POST" });
  });

  it("plans an unloaded Ollama model at the conservative default, never the architecture max", async () => {
    const fetchImpl = jsonResponder({
      "/api/ps": { models: [] },
      "/api/show": { model_info: { "qwen.context_length": 262_144 } }
    });
    await expect(
      fetchContextWindow("http://localhost:11434/v1", "qwen", { fetchImpl })
    ).resolves.toEqual({ contextTokens: DEFAULT_MAX_CONTEXT_TOKENS, source: "ollama-planned" });
  });

  it("plans an unloaded Ollama model at the num_ctx its Modelfile pins, capped by the maximum", async () => {
    const show = (parameters: string, max: number) =>
      jsonResponder({
        "/api/ps": { models: [] },
        "/api/show": { parameters, model_info: { "qwen.context_length": max } }
      });
    const url = "http://localhost:11434/v1";
    await expect(
      fetchContextWindow(url, "qwen", {
        fetchImpl: show('stop "<|im_end|>"\nnum_ctx                        32768', 262_144)
      })
    ).resolves.toEqual({ contextTokens: 32_768, source: "ollama-planned" });
    await expect(
      fetchContextWindow(url, "qwen", { fetchImpl: show("num_ctx 131072", 8_192) })
    ).resolves.toEqual({ contextTokens: 8_192, source: "ollama-planned" });
    await expect(
      fetchContextWindow(url, "tiny", { fetchImpl: show("temperature 0.7", 2_048) })
    ).resolves.toEqual({ contextTokens: 2_048, source: "ollama-planned" });
  });

  it("reads num_ctx only from its own Modelfile line", () => {
    expect(parseOllamaModelfileNumCtx({ parameters: "num_ctx 16384\nnum_predict 128" })).toBe(
      16_384
    );
    expect(parseOllamaModelfileNumCtx({ parameters: "num_predict 4096" })).toBeUndefined();
    expect(parseOllamaModelfileNumCtx({ parameters: "num_ctx 12" })).toBeUndefined();
    expect(parseOllamaModelfileNumCtx({})).toBeUndefined();
  });

  it("prefers the context Ollama loaded (/api/ps) over the architecture max", async () => {
    const fetchImpl = jsonResponder({
      "/api/ps": { models: [{ name: "qwen:latest", model: "qwen:latest", context_length: 8_192 }] },
      "/api/show": { model_info: { "qwen.context_length": 262_144 } }
    });
    await expect(
      fetchContextWindow("http://localhost:11434/v1", "qwen", { fetchImpl })
    ).resolves.toEqual({ contextTokens: 8_192, source: "ollama-loaded" });
  });

  it("strips the /v1 suffix before probing native endpoints", async () => {
    const fetchImpl = jsonResponder({
      "/api/v0/models": { data: [{ id: "m", loaded_context_length: 8_192 }] }
    });
    await fetchContextWindow("http://localhost:1234/v1", "m", { fetchImpl });
    expect(fetchImpl).toHaveBeenCalledWith(
      "http://localhost:1234/api/v0/models",
      expect.anything()
    );
  });

  it("returns undefined when nothing answers", async () => {
    const fetchImpl = jsonResponder({});
    expect(
      await fetchContextWindow("http://localhost:1234/v1", "m", { fetchImpl })
    ).toBeUndefined();
  });

  it("does not probe llama.cpp /props on a hosted provider URL", async () => {
    const fetchImpl = jsonResponder({});
    await fetchContextWindow("https://openrouter.ai/api/v1", "m", { fetchImpl });
    const urls = fetchImpl.mock.calls.map((call) => String(call[0]));
    expect(urls.some((url) => url.includes("/props"))).toBe(false);
    expect(urls.some((url) => url.includes("/api/v0/models"))).toBe(false);
    expect(urls.some((url) => url.includes("/v1/models") || url.endsWith("/models"))).toBe(true);
  });
});

describe("authenticated probes", () => {
  afterEach(() => resetServingModelDescriptors());

  /** A server that guards every route behind its key (vLLM --api-key, Splash, proxies). */
  function keyGuardedServer(body: unknown) {
    return vi.fn(async (_url: string, init?: { headers?: Record<string, string> }) =>
      init?.headers?.authorization === "Bearer secret"
        ? { ok: true, json: async () => body }
        : { ok: false, json: async () => ({ error: "invalid or missing API key" }) }
    );
  }

  const listing = { data: [{ id: "m", max_model_len: 160_000, context_length: 160_000 }] };

  it("finds nothing on a key-guarded server without the gateway's headers", async () => {
    const fetchImpl = keyGuardedServer(listing);
    await expect(
      fetchContextWindow("http://127.0.0.1:1235/v1", "m", { fetchImpl })
    ).resolves.toBeUndefined();
  });

  it("discovers the window with the gateway's headers and keeps them on the endpoint origin", async () => {
    const fetchImpl = keyGuardedServer(listing);
    await expect(
      fetchContextWindow("http://127.0.0.1:1235/v1", "m", {
        fetchImpl,
        headers: { authorization: "Bearer secret" }
      })
    ).resolves.toEqual({ contextTokens: 160_000, source: "provider-model" });
    for (const [url] of fetchImpl.mock.calls) {
      expect(new URL(String(url)).origin).toBe("http://127.0.0.1:1235");
    }
  });

  it("threads headers through the cache and re-probes on force", async () => {
    const fetchImpl = keyGuardedServer(listing);
    const cache = new ContextWindowCache();
    await cache.refresh("http://127.0.0.1:1235/v1", "m", { fetchImpl });
    expect(cache.get("http://127.0.0.1:1235/v1", "m")).toBeUndefined();
    // Inside the failure TTL only a forced refresh probes again.
    await cache.refresh("http://127.0.0.1:1235/v1", "m", {
      fetchImpl,
      force: true,
      headers: { authorization: "Bearer secret" }
    });
    expect(cache.get("http://127.0.0.1:1235/v1", "m")?.contextTokens).toBe(160_000);
  });
});

describe("ContextWindowCache", () => {
  it("probes once and serves the cached value afterwards", async () => {
    const fetchImpl = jsonResponder({ "/props": { n_ctx: 65_536 } });
    const cache = new ContextWindowCache();

    const first = await cache.refresh("http://localhost:8080/v1", "m", { fetchImpl });
    const calls = fetchImpl.mock.calls.length;
    const second = await cache.refresh("http://localhost:8080/v1", "m", { fetchImpl });

    expect(first).toEqual(second);
    expect(fetchImpl.mock.calls.length).toBe(calls);
    expect(cache.get("http://localhost:8080/v1", "m")?.contextTokens).toBe(65_536);
  });

  it("does not retry a failed probe on every request", async () => {
    const fetchImpl = jsonResponder({});
    const cache = new ContextWindowCache();

    await cache.refresh("http://localhost:8080/v1", "m", { fetchImpl });
    const calls = fetchImpl.mock.calls.length;
    await cache.refresh("http://localhost:8080/v1", "m", { fetchImpl });

    expect(fetchImpl.mock.calls.length).toBe(calls);
  });

  it("keeps entries per model", async () => {
    const fetchImpl = jsonResponder({
      "/api/v0/models": {
        data: [
          { id: "a", loaded_context_length: 8_192 },
          { id: "b", loaded_context_length: 32_768 }
        ]
      }
    });
    const cache = new ContextWindowCache();
    await cache.refresh("http://localhost:1234/v1", "a", { fetchImpl });
    await cache.refresh("http://localhost:1234/v1", "b", { fetchImpl });

    expect(cache.get("http://localhost:1234/v1", "a")?.contextTokens).toBe(8_192);
    expect(cache.get("http://localhost:1234/v1", "b")?.contextTokens).toBe(32_768);
  });
});

/** A fetch that answers `body` after `ms` of fake time, and honours the abort signal. */
function slowFetch(ms: number, body: unknown) {
  return vi.fn(
    (_url: string, init?: { signal?: AbortSignal }) =>
      new Promise<{ ok: boolean; json: () => Promise<unknown> }>((resolve, reject) => {
        const timer = setTimeout(() => resolve({ ok: true, json: async () => body }), ms);
        init?.signal?.addEventListener("abort", () => {
          clearTimeout(timer);
          reject(new Error("aborted"));
        });
      })
  );
}

function instantFetch(body: unknown) {
  return vi.fn(async (_url: string, _init?: unknown) => ({ ok: true, json: async () => body }));
}

describe("ContextWindowCache and an unloaded Ollama model", () => {
  it("replaces the plan with the loaded window on the next refresh, then keeps it", async () => {
    let loaded = false;
    const fetchImpl = vi.fn(async (url: string, _init?: unknown) => {
      const body = url.endsWith("/api/ps")
        ? {
            models: loaded
              ? [{ name: "qwen:latest", model: "qwen:latest", context_length: 32_768 }]
              : []
          }
        : url.endsWith("/api/show")
          ? { model_info: { "qwen.context_length": 262_144 } }
          : undefined;
      return { ok: body !== undefined, json: async () => body ?? {} };
    });
    const cache = new ContextWindowCache();
    const url = "http://localhost:11434/v1";

    await expect(cache.refresh(url, "qwen", { fetchImpl })).resolves.toEqual({
      contextTokens: DEFAULT_MAX_CONTEXT_TOKENS,
      source: "ollama-planned"
    });
    loaded = true;
    // Well inside the 5 minute TTL: a plan is not a fresh answer.
    await expect(cache.refresh(url, "qwen", { fetchImpl })).resolves.toEqual({
      contextTokens: 32_768,
      source: "ollama-loaded"
    });
    const probes = fetchImpl.mock.calls.length;
    await cache.refresh(url, "qwen", { fetchImpl });
    expect(fetchImpl.mock.calls.length).toBe(probes);
    expect(cache.get(url, "qwen")?.source).toBe("ollama-loaded");
  });

  it("budgets the loaded window, not the plan, once /api/ps reports it", () => {
    const planned = {
      contextTokens: DEFAULT_MAX_CONTEXT_TOKENS,
      source: "ollama-planned" as const
    };
    const loaded = { contextTokens: 32_768, source: "ollama-loaded" as const };
    const options = { providerUrl: "http://localhost:11434/v1", provider: "ollama" };
    expect(resolveContextWindow(131_072, planned, true, options).tokens).toBe(
      DEFAULT_MAX_CONTEXT_TOKENS
    );
    expect(resolveContextWindow(65_536, loaded, true, options).tokens).toBe(32_768);
  });
});

describe("ContextWindowCache bounded wait", () => {
  const HOSTED = "https://api.example.test/v1";
  const listing = { data: [{ id: "m", context_length: 131_072 }] };

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("stops waiting at the bound while the probe finishes in the background", async () => {
    vi.useFakeTimers();
    const fetchImpl = slowFetch(3_000, listing);
    const cache = new ContextWindowCache();

    const waited = cache.refresh(HOSTED, "m", { fetchImpl, waitMs: 1_000 });
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(waited).resolves.toBeUndefined();
    expect(cache.get(HOSTED, "m")).toBeUndefined();

    await vi.advanceTimersByTimeAsync(2_000);
    expect(cache.get(HOSTED, "m")).toEqual({ contextTokens: 131_072, source: "provider-model" });
  });

  it("returns the probe's answer at once when it beats the bound", async () => {
    vi.useFakeTimers();
    const cache = new ContextWindowCache();
    const answer = await cache.refresh(HOSTED, "m", {
      fetchImpl: instantFetch(listing),
      waitMs: 1_000
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(answer?.contextTokens).toBe(131_072);
  });

  it("hands the stale value to a caller that ran out of time", async () => {
    vi.useFakeTimers();
    const cache = new ContextWindowCache(100);
    await cache.refresh(HOSTED, "m", { fetchImpl: instantFetch(listing) });
    await vi.advanceTimersByTimeAsync(200);

    const waited = cache.refresh(HOSTED, "m", {
      fetchImpl: slowFetch(3_000, { data: [{ id: "m", context_length: 8_192 }] }),
      waitMs: 500
    });
    await vi.advanceTimersByTimeAsync(500);
    expect((await waited)?.contextTokens).toBe(131_072);
  });

  it("joins the probe already in flight instead of starting another", async () => {
    vi.useFakeTimers();
    const fetchImpl = slowFetch(3_000, listing);
    const cache = new ContextWindowCache();
    const meter = cache.refresh(HOSTED, "m", { fetchImpl });
    const send = cache.refresh(HOSTED, "m", { fetchImpl, waitMs: 1_000 });
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(send).resolves.toBeUndefined();
    const calls = fetchImpl.mock.calls.length;

    await vi.advanceTimersByTimeAsync(2_000);
    await expect(meter).resolves.toMatchObject({ contextTokens: 131_072 });
    expect(fetchImpl.mock.calls.length).toBe(calls);
  });

  it("notes a probe failure that arrives after the caller stopped waiting", async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    try {
      // The held listing is read after the first local candidate answered.
      const cache = new ContextWindowCache(undefined, undefined, () => {
        throw new Error("listing source failed");
      });
      const waited = cache.refresh("http://127.0.0.1:1234/v1", "m", {
        fetchImpl: slowFetch(3_000, { data: [] }),
        waitMs: 1_000
      });
      await vi.advanceTimersByTimeAsync(1_000);
      await expect(waited).resolves.toBeUndefined();

      await vi.advanceTimersByTimeAsync(3_000);
      await vi.runOnlyPendingTimersAsync();
      expect(warn).toHaveBeenCalledWith(expect.stringContaining("context-window-cache.late-probe"));
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off("unhandledRejection", unhandled);
    }
  });

  it("surfaces a probe failure to a caller still waiting", async () => {
    const cache = new ContextWindowCache(undefined, undefined, () => {
      throw new Error("listing source failed");
    });
    await expect(
      cache.refresh(HOSTED, "m", { fetchImpl: jsonResponder({}), waitMs: 1_000 })
    ).rejects.toThrow("listing source failed");
  });
});

describe("fetchContextWindow probe budget", () => {
  afterEach(() => vi.useRealTimers());

  it("spends two request timeouts on a hung local server, not one per candidate", async () => {
    vi.useFakeTimers();
    const fetchImpl = slowFetch(60_000, {});
    const probe = fetchContextWindow("http://127.0.0.1:1234/v1", "m", { fetchImpl });
    await vi.advanceTimersByTimeAsync(8_000);
    await expect(probe).resolves.toBeUndefined();
    expect(fetchImpl.mock.calls.map((call) => String(call[0]))).toEqual([
      "http://127.0.0.1:1234/api/v1/models",
      "http://127.0.0.1:1234/api/v0/models"
    ]);
  });

  it("tries the hosted candidates in order and stops at the first that parses", async () => {
    const fetchImpl = vi.fn(async (url: string, _init?: unknown) => ({
      ok: true,
      json: async () =>
        url === "https://api.example.test/models"
          ? { data: [{ id: "m", context_length: 32_000 }] }
          : { data: [{ id: "other" }] }
    }));
    await expect(
      fetchContextWindow("https://api.example.test/v3", "m", { fetchImpl })
    ).resolves.toEqual({ contextTokens: 32_000, source: "provider-model" });
    expect(fetchImpl.mock.calls.map((call) => String(call[0]))).toEqual([
      "https://api.example.test/v1/models",
      "https://api.example.test/models"
    ]);
  });

  it("still lets a slow listing finish inside the budget after fast misses", async () => {
    vi.useFakeTimers();
    const body = { data: [{ id: "m", context_length: 64_000 }] };
    const fetchImpl = vi.fn((url: string, init?: { signal?: AbortSignal }) =>
      url.endsWith("/v3/models")
        ? slowFetch(3_500, body)(url, init)
        : Promise.resolve({ ok: false, json: async () => ({}) })
    );
    const probe = fetchContextWindow("https://api.example.test/v3", "m", { fetchImpl });
    await vi.advanceTimersByTimeAsync(3_500);
    await expect(probe).resolves.toEqual({ contextTokens: 64_000, source: "provider-model" });
  });
});

describe("contextWindowResolveOptions (hosted, nothing discovered)", () => {
  afterEach(() => {
    resetModelsDevCatalogCache();
  });

  it("plans a hosted model no catalog row knows for its models.dev window", async () => {
    const catalog = {
      anthropic: {
        models: { "claude-opus-5-5": { id: "claude-opus-5-5", limit: { context: 1_000_000 } } }
      }
    };
    await primeModelsDevModel("claude-opus-5-5", "anthropic", {
      url: "http://localhost/catalog.json",
      fetchImpl: async () => new Response(JSON.stringify(catalog), { status: 200 })
    });
    const options = contextWindowResolveOptions({
      providerUrl: "https://api.anthropic.com",
      provider: "anthropic",
      modelId: "claude-opus-5-5"
    });

    expect(options.profileMaxContextTokens).toBe(1_000_000);
    expect(resolveContextWindow(DEFAULT_MAX_CONTEXT_TOKENS, undefined, true, options)).toEqual({
      tokens: 1_000_000,
      source: "profile"
    });
  });

  it("stays assumed when models.dev does not know the hosted model either", () => {
    const options = contextWindowResolveOptions({
      providerUrl: "https://api.anthropic.com",
      provider: "anthropic",
      modelId: "claude-unlisted"
    });
    expect(resolveContextWindow(DEFAULT_MAX_CONTEXT_TOKENS, undefined, true, options)).toEqual({
      tokens: DEFAULT_MAX_CONTEXT_TOKENS,
      source: "assumed"
    });
  });
});

describe("a hosted input cap bounds the prompt, not the window", () => {
  afterEach(() => {
    resetModelsDevCatalogCache();
  });

  async function primeCapped(): Promise<void> {
    const catalog = {
      acme: {
        models: {
          "acme-large": {
            id: "acme-large",
            limit: { context: 400_000, input: 272_000, output: 128_000 }
          }
        }
      }
    };
    await primeModelsDevModel("acme-large", "acme", {
      url: "http://localhost/catalog.json",
      fetchImpl: async () => new Response(JSON.stringify(catalog), { status: 200 })
    });
  }

  it("keeps the meter window and caps the prompt ceiling at limit.input", async () => {
    await primeCapped();
    const options = contextWindowResolveOptions({
      providerUrl: "https://api.acme.example/v1",
      provider: "acme",
      modelId: "acme-large"
    });
    expect(options.profileMaxInputTokens).toBe(272_000);

    const window = resolveContextWindow(DEFAULT_MAX_CONTEXT_TOKENS, undefined, true, options);
    expect(window).toEqual({ tokens: 400_000, source: "profile", promptCeilingTokens: 272_000 });
    expect(promptWindowTokens(window)).toBe(272_000);
  });

  it("applies to a discovered or declared hosted window too, and only when it binds", () => {
    const options = { providerUrl: "https://api.acme.example/v1", profileMaxInputTokens: 272_000 };
    const discovered = { contextTokens: 400_000, source: "provider-model" as const };
    expect(promptWindowTokens(resolveContextWindow(65_536, discovered, true, options))).toBe(
      272_000
    );
    const small = { contextTokens: 128_000, source: "provider-model" as const };
    const smallWindow = resolveContextWindow(65_536, small, true, options);
    expect(smallWindow).toEqual({ tokens: 128_000, source: "discovered" });
    expect(promptWindowTokens(smallWindow)).toBe(128_000);
  });

  it("leaves a local stack and the manual setting alone", () => {
    const cap = { profileMaxInputTokens: 272_000 };
    const loaded = { contextTokens: 400_000, source: "llama-cpp-props" as const };
    expect(
      resolveContextWindow(65_536, loaded, true, {
        providerUrl: "http://localhost:8080/v1",
        ...cap
      })
    ).toEqual({ tokens: 400_000, source: "discovered" });
    expect(
      resolveContextWindow(500_000, undefined, false, {
        providerUrl: "https://api.acme.example/v1",
        ...cap
      })
    ).toEqual({ tokens: 500_000, source: "manual" });
  });
});

describe("local detection agrees between discovery and resolve", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetServingModelDescriptors();
  });

  it("probes LM Studio's native API on a LAN address", async () => {
    const fetchImpl = jsonResponder({
      "/api/v1/models": {
        models: [
          {
            key: "lan-model",
            loaded_instances: [{ id: "i", config: { context_length: 49_152 } }]
          }
        ]
      }
    });
    await expect(
      fetchContextWindow("http://192.168.1.20:1234/v1", "lan-model", {
        fetchImpl,
        provider: "lmstudio"
      })
    ).resolves.toMatchObject({ contextTokens: 49_152 });
    expect(fetchImpl.mock.calls[0]?.[0]).toBe("http://192.168.1.20:1234/api/v1/models");
  });

  it("reads /props of a custom llama.cpp on a tailnet host", async () => {
    const fetchImpl = jsonResponder({
      "/props": { default_generation_settings: { n_ctx: 98_304 } }
    });
    await expect(
      fetchContextWindow("http://100.100.1.2:8080/v1", "any", { fetchImpl, provider: "custom" })
    ).resolves.toEqual({ contextTokens: 98_304, source: "llama-cpp-props" });
  });

  it("reaches the same probes through the cache with the session provider", async () => {
    const fetchImpl = jsonResponder({
      "/props": { default_generation_settings: { n_ctx: 24_576 } }
    });
    const cache = new ContextWindowCache();
    await cache.refresh("http://studio.local:8080/v1", "any", { fetchImpl, provider: "custom" });
    expect(cache.get("http://studio.local:8080/v1", "any")?.contextTokens).toBe(24_576);
  });

  it("never sends native probes to a public host", async () => {
    const fetchImpl = jsonResponder({});
    await fetchContextWindow("https://api.example.com/v1", "m", { fetchImpl, provider: "custom" });
    const urls = fetchImpl.mock.calls.map((call) => String(call[0]));
    expect(urls.length).toBeGreaterThan(0);
    expect(urls.some((url) => /\/props$|\/api\//.test(url))).toBe(false);
  });

  it("clamps a pending tailnet stack like a local one, not like a hosted API", () => {
    expect(
      resolveContextWindow(106_496, undefined, true, {
        providerUrl: "http://100.100.1.2:8080/v1",
        provider: "custom",
        profileMaxContextTokens: 1_000_000
      })
    ).toEqual({ tokens: DEFAULT_MAX_CONTEXT_TOKENS, source: "assumed" });
  });
});

describe("hosted /models context fields", () => {
  it("takes OpenRouter's default upstream window when it is smaller than the model's largest", () => {
    expect(
      parseProviderModelContextWindow(
        {
          data: [
            {
              id: "deepseek/deepseek-v4",
              context_length: 1_048_576,
              top_provider: { context_length: 163_840 }
            }
          ]
        },
        "deepseek/deepseek-v4"
      )
    ).toEqual({ contextTokens: 163_840, source: "provider-model" });
  });

  it("reads Groq's context_window", () => {
    expect(
      parseProviderModelContextWindow(
        { data: [{ id: "llama-3.3-70b-versatile", context_window: 131_072 }] },
        "llama-3.3-70b-versatile"
      )
    ).toEqual({ contextTokens: 131_072, source: "provider-model" });
  });
});

describe("declared per-model window", () => {
  it("beats settings and catalogs, but never exceeds the window the server loaded", () => {
    const options = { providerUrl: "http://localhost:1234/v1", declaredContextTokens: 200_000 };
    expect(resolveContextWindow(65_536, undefined, true, options)).toEqual({
      tokens: 200_000,
      source: "manual"
    });
    expect(
      resolveContextWindow(
        65_536,
        { contextTokens: 131_072, source: "llama-cpp-props" },
        true,
        options
      )
    ).toEqual({ tokens: 131_072, source: "manual" });
    expect(resolveContextWindow(65_536, undefined, false, options).tokens).toBe(200_000);
  });
});

describe("fetchContextWindow with a held listing", () => {
  const BASE = "https://api.example.test/v1";
  const body = {
    data: [
      { id: "model-a", context_length: 200000, top_provider: { context_length: 128000 } },
      { id: "model-b", max_model_len: 32768 }
    ]
  };
  const rows = body.data.map((row) => listingFacts(row)!);

  function countingFetch(reply: unknown = body) {
    const urls: string[] = [];
    const fetchImpl = async (url: string) => {
      urls.push(url);
      return { ok: true, json: async () => reply };
    };
    return { urls, fetchImpl };
  }

  it("answers from the listing without fetching, as the live body would", async () => {
    const live = countingFetch();
    const expected = await fetchContextWindow(BASE, "model-a", { fetchImpl: live.fetchImpl });
    expect(expected).toEqual({ contextTokens: 128000, source: "provider-model" });
    expect(live.urls).toEqual([`${BASE}/models`]);

    const held = countingFetch();
    const answer = await fetchContextWindow(BASE, "model-a", {
      fetchImpl: held.fetchImpl,
      listing: (url) => (url === BASE ? rows : undefined)
    });
    expect(answer).toEqual(expected);
    expect(held.urls).toEqual([]);
  });

  it("fetches when the listing does not name the model or is not held for this URL", async () => {
    const miss = countingFetch();
    await fetchContextWindow(BASE, "model-c", { fetchImpl: miss.fetchImpl, listing: () => rows });
    expect(miss.urls).toContain(`${BASE}/models`);

    const otherUrl = countingFetch();
    await fetchContextWindow(BASE, "model-a", {
      fetchImpl: otherUrl.fetchImpl,
      listing: (url) => (url === "https://elsewhere.test/v1" ? rows : undefined)
    });
    expect(otherUrl.urls).toContain(`${BASE}/models`);
  });

  it("ContextWindowCache uses the listing, and a forced re-probe ignores it", async () => {
    const cache = new ContextWindowCache(undefined, undefined, () => rows);
    const first = countingFetch();
    expect(
      (await cache.refresh(BASE, "model-b", { fetchImpl: first.fetchImpl }))?.contextTokens
    ).toBe(32768);
    expect(first.urls).toEqual([]);

    const forced = countingFetch({ data: [{ id: "model-b", max_model_len: 65536 }] });
    const refreshed = await cache.refresh(BASE, "model-b", {
      fetchImpl: forced.fetchImpl,
      force: true
    });
    expect(refreshed?.contextTokens).toBe(65536);
    expect(forced.urls).toEqual([`${BASE}/models`]);
  });
});
