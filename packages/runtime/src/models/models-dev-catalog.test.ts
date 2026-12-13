import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cachedModelsDevModel,
  getModelsDevModel,
  modelsDevNeedsPriming,
  parseModelsDevCatalog,
  primeModelsDevModel,
  resetModelsDevCatalogCache
} from "./models-dev-catalog.js";
import { resetModelIdentityRefs, setDeclaredModelRefs } from "./model-identity.js";
import {
  recordObservedServedModel,
  resetServingModelDescriptors
} from "./serving-model-registry.js";

afterEach(() => {
  resetModelsDevCatalogCache();
  vi.restoreAllMocks();
});

describe("models.dev catalog identity and normalization", () => {
  it("normalizes an api.json provider model and only accepts exact ids", () => {
    const catalog = {
      openai: {
        id: "openai",
        models: {
          "gpt-5": {
            id: "gpt-5",
            name: "GPT 5",
            family: "gpt",
            tool_call: true,
            attachment: true,
            reasoning: true,
            structured_output: true,
            temperature: false,
            modalities: { input: ["text", "image"], output: ["text"] },
            limit: { context: 400_000, input: 272_000, output: 32_000 }
          }
        }
      }
    };
    expect(parseModelsDevCatalog(catalog, "openai/gpt-5")).toMatchObject({
      canonicalId: "gpt-5",
      providerId: "openai",
      modelId: "gpt-5",
      family: "gpt",
      capabilities: {
        tool_call: true,
        attachment: true,
        reasoning: true,
        structured_output: true,
        temperature: false
      },
      modalities: { input: ["text", "image"], output: ["text"] },
      limits: { context: 400_000, input: 272_000, output: 32_000 },
      source: "models.dev"
    });
    expect(parseModelsDevCatalog(catalog, "GPT 5")).toBeUndefined();
    expect(parseModelsDevCatalog(catalog, "gpt-5")).toBeDefined();
  });

  it("inherits catalog.json base metadata and applies provider overrides", () => {
    const catalog = {
      providers: {
        relay: {
          models: {
            "claude-opus": {
              id: "claude-opus",
              base_model: "anthropic/claude-opus",
              tool_call: false,
              limit: { context: 100_000, output: 8_000 }
            }
          }
        }
      },
      models: {
        "anthropic/claude-opus": {
          id: "anthropic/claude-opus",
          name: "Claude Opus",
          family: "claude-opus",
          tool_call: true,
          reasoning: true,
          attachment: true,
          modalities: { input: ["text", "image"], output: ["text"] },
          limit: { context: 200_000, input: 180_000, output: 32_000 }
        }
      }
    };
    expect(parseModelsDevCatalog(catalog, "relay/claude-opus")).toMatchObject({
      canonicalId: "anthropic/claude-opus",
      modelId: "claude-opus",
      providerId: "relay",
      name: "Claude Opus",
      capabilities: { tool_call: false, reasoning: true, attachment: true },
      limits: { context: 100_000, input: 180_000, output: 8_000 }
    });
  });

  it("rejects an ambiguous unqualified model id", () => {
    const catalog = {
      alpha: { models: { "shared-id": { id: "shared-id", family: "a" } } },
      beta: { models: { "shared-id": { id: "shared-id", family: "b" } } }
    };
    expect(parseModelsDevCatalog(catalog, "shared-id")).toBeUndefined();
    expect(parseModelsDevCatalog(catalog, "alpha/shared-id")?.family).toBe("a");
  });

  it("prefers the provider-qualified entry over relay keys with the same lab id", () => {
    const catalog = {
      openai: { models: { "gpt-5.4": { id: "gpt-5.4", family: "canonical" } } },
      relay: { models: { "openai/gpt-5.4": { id: "openai/gpt-5.4", family: "relay" } } }
    };

    expect(parseModelsDevCatalog(catalog, "openai/gpt-5.4")?.family).toBe("canonical");
    expect(parseModelsDevCatalog(catalog, "relay/openai/gpt-5.4")?.family).toBe("relay");
  });
});

describe("models.dev catalog fetching", () => {
  const url = "https://catalog.example.test/api.json";
  const payload = { p: { models: { m: { id: "m", family: "family" } } } };

  it("shares concurrent requests and caches the payload for the TTL", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify(payload), { status: 200 }));
    const results = await Promise.all([
      getModelsDevModel("p/m", { url, fetchImpl }),
      getModelsDevModel("m", { url, fetchImpl })
    ]);
    expect(results.map((item) => item?.family)).toEqual(["family", "family"]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    await getModelsDevModel("p/m", { url, fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("primes a provider-qualified model for synchronous request assembly", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify(payload), { status: 200 }));
    await expect(primeModelsDevModel("m", "p", { url, fetchImpl })).resolves.toMatchObject({
      providerId: "p",
      modelId: "m"
    });
    expect(cachedModelsDevModel("m", "p")?.family).toBe("family");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("serves last-known-good data after a failed refresh and cools down retries", async () => {
    let now = 10_000;
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(payload), { status: 200 }))
      .mockRejectedValue(new Error("offline"));
    expect(
      await getModelsDevModel("p/m", { url, fetchImpl, ttlMs: 1_000, now: () => now })
    ).toMatchObject({ family: "family" });
    now += 2_000;
    expect(await getModelsDevModel("p/m", { url, fetchImpl, now: () => now })).toMatchObject({
      family: "family"
    });
    expect(await getModelsDevModel("p/m", { url, fetchImpl, now: () => now })).toMatchObject({
      family: "family"
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("fails open when the endpoint cannot be reached", async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error("offline"));
    expect(await getModelsDevModel("p/m", { url, fetchImpl })).toBeUndefined();
    expect(await getModelsDevModel("p/m", { url, fetchImpl })).toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe("models.dev priming after an outage", () => {
  const url = "https://catalog.example.test/api.json";
  const payload = { p: { models: { m: { id: "m", family: "family" } } } };

  it("retries a miss caused by an outage once the failure cooldown passed", async () => {
    let now = 10_000;
    const fetchImpl = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockImplementation(async () => new Response(JSON.stringify(payload), { status: 200 }));
    const options = { url, fetchImpl, now: () => now };
    expect(modelsDevNeedsPriming("m", "p", options.now)).toBe(true);
    expect(await primeModelsDevModel("m", "p", options)).toBeUndefined();
    expect(cachedModelsDevModel("m", "p")).toBeNull();

    now += 1_000;
    expect(modelsDevNeedsPriming("m", "p", options.now)).toBe(false);
    await primeModelsDevModel("m", "p", options);
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    now += 60_000;
    expect(modelsDevNeedsPriming("m", "p", options.now)).toBe(true);
    expect(await primeModelsDevModel("m", "p", options)).toMatchObject({ family: "family" });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(cachedModelsDevModel("m", "p")?.family).toBe("family");
    expect(modelsDevNeedsPriming("m", "p", options.now)).toBe(false);
  });

  it("settles a model a fetched catalog does not list", async () => {
    let now = 10_000;
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify(payload), { status: 200 }));
    const options = { url, fetchImpl, now: () => now };
    expect(await primeModelsDevModel("missing", "p", options)).toBeUndefined();
    now += 60_000;
    expect(modelsDevNeedsPriming("missing", "p", options.now)).toBe(false);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("re-checks a settled miss after the catalog TTL so a later listing is found", async () => {
    let now = 10_000;
    let body: Record<string, unknown> = payload;
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify(body), { status: 200 }));
    const options = { url, fetchImpl, ttlMs: 60_000, now: () => now };
    expect(await primeModelsDevModel("later", "p", options)).toBeUndefined();
    body = { p: { models: { later: { id: "later", family: "fresh" } } } };
    now += 30_000;
    expect(modelsDevNeedsPriming("later", "p", options.now)).toBe(false);
    now += 31_000;
    expect(modelsDevNeedsPriming("later", "p", options.now)).toBe(true);
    expect(await primeModelsDevModel("later", "p", options)).toMatchObject({ family: "fresh" });
  });

  it("retries a miss answered from the last-known-good body once the cooldown passed", async () => {
    let now = 10_000;
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(payload), { status: 200 }))
      .mockRejectedValue(new Error("offline"));
    const options = { url, fetchImpl, ttlMs: 1_000, now: () => now };
    await primeModelsDevModel("m", "p", options);
    now += 2_000;
    expect(await primeModelsDevModel("missing", "p", options)).toBeUndefined();
    expect(modelsDevNeedsPriming("missing", "p", options.now)).toBe(false);
    now += 60_000;
    expect(modelsDevNeedsPriming("missing", "p", options.now)).toBe(true);
  });

  it("retries a miss answered from the bundled snapshot once the cooldown passed", async () => {
    let now = 10_000;
    const fetchImpl = vi.fn().mockRejectedValue(new Error("offline"));
    const options = { fetchImpl, now: () => now };
    expect(await primeModelsDevModel("acme-unreleased-1", "acme", options)).toBeUndefined();
    now += 60_000;
    expect(modelsDevNeedsPriming("acme-unreleased-1", "acme", options.now)).toBe(true);
  });

  it("finds a model newer than the fallback body once the live catalog answers", async () => {
    let now = 10_000;
    const fresh = { p: { models: { m: { id: "m" }, newer: { id: "newer", family: "next" } } } };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(payload), { status: 200 }))
      .mockRejectedValueOnce(new Error("offline"))
      .mockImplementation(async () => new Response(JSON.stringify(fresh), { status: 200 }));
    const options = { url, fetchImpl, ttlMs: 1_000, now: () => now };
    await primeModelsDevModel("m", "p", options);
    now += 2_000;
    expect(await primeModelsDevModel("newer", "p", options)).toBeUndefined();
    now += 60_000;
    expect(await primeModelsDevModel("newer", "p", options)).toMatchObject({ family: "next" });
    expect(modelsDevNeedsPriming("newer", "p", options.now)).toBe(false);
  });

  it("keeps a primed record under its provider, not under the catalog id", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify(payload), { status: 200 }));
    await primeModelsDevModel("m", "p", { url, fetchImpl });
    expect(cachedModelsDevModel("p/m")).toBeUndefined();
    expect(cachedModelsDevModel("m")).toBeUndefined();
  });
});

describe("models.dev lookups through the served model's identity", () => {
  const url = "https://catalog.example.test/api.json";
  const payload = {
    azure: { models: { "gpt-5.4": { id: "gpt-5.4", limit: { context: 400_000 } } } },
    togetherai: {
      models: {
        "meta-llama/Llama-3.3-70B": { id: "meta-llama/Llama-3.3-70B", limit: { context: 131_072 } }
      }
    },
    fireworks: {
      models: {
        "meta-llama/Llama-3.3-70B": { id: "meta-llama/Llama-3.3-70B", limit: { context: 8_192 } }
      }
    }
  };
  const fetchImpl = async () => new Response(JSON.stringify(payload), { status: 200 });

  afterEach(() => {
    resetModelIdentityRefs();
    resetServingModelDescriptors();
  });

  it("maps Mokun's together id onto models.dev togetherai, where the bare id is ambiguous", async () => {
    expect(parseModelsDevCatalog(payload, "meta-llama/Llama-3.3-70B")).toBeUndefined();
    const model = await primeModelsDevModel("meta-llama/Llama-3.3-70B", "together", {
      url,
      fetchImpl
    });
    expect(model?.limits.context).toBe(131_072);
    expect(cachedModelsDevModel("meta-llama/Llama-3.3-70B", "together")?.providerId).toBe(
      "togetherai"
    );
  });

  it("resolves a declared Azure deployment through its model, cached under the deployment", async () => {
    setDeclaredModelRefs("azure", { "my-coder": "gpt-5.4" });
    await primeModelsDevModel("my-coder", "azure", { url, fetchImpl });
    expect(cachedModelsDevModel("my-coder", "azure")?.limits.context).toBe(400_000);
  });

  it("resolves an undeclared deployment through the model the hosted endpoint reported", async () => {
    const endpoint = "https://res.openai.azure.com/openai/v1";
    expect(
      await primeModelsDevModel("my-coder", "azure", { url, fetchImpl }, endpoint)
    ).toBeUndefined();
    recordObservedServedModel(endpoint, "my-coder", "gpt-5.4-2026-03-05");
    const model = await primeModelsDevModel("my-coder", "azure", { url, fetchImpl }, endpoint);
    expect(model?.modelId).toBe("gpt-5.4");
    expect(cachedModelsDevModel("my-coder", "azure")?.limits.context).toBe(400_000);
  });
});
