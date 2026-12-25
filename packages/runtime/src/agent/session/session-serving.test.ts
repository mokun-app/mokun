import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AgentStore } from "../store/agent-store.js";
import { ContextWindowCache } from "../../models/context-window-cache.js";
import { RoleGatewayRegistry } from "../../provider/role-gateway-registry.js";
import { defaultSettings } from "../../settings/app-settings.js";
import {
  recordObservedServedModel,
  resetServingModelDescriptors
} from "../../models/serving-model-registry.js";
import { resetModelsDevCatalogCache } from "../../models/models-dev-catalog.js";
import type { ProviderGateway } from "../../models/provider-types.js";

import {
  appDefaultPickOf,
  buildServingContext,
  SEND_PROBE_WAIT_MS,
  pinIdleForkServing,
  prepareServingModel,
  refreshContextWindowMeter,
  resolveMaxPromptTokens,
  sessionPickOf,
  watchContextWindowMeter,
  type ServingHost
} from "./session-serving.js";

function fixture(settings: Partial<ServingHost["settings"]> = {}) {
  const gateways = new Map<string, ProviderGateway>();
  const gatewayFor = (provider: string): ProviderGateway => {
    let gateway = gateways.get(provider);
    if (!gateway) {
      gateway = { provider } as unknown as ProviderGateway;
      gateways.set(provider, gateway);
    }
    return gateway;
  };
  const store = new AgentStore({ activeModel: "qwen-local" });
  store.beginSession({
    sessionId: "chat-a",
    modelPick: { provider: "llamacpp", model: "qwen-local" }
  });
  const ctx = {
    settings: { ...defaultSettings, provider: "llamacpp", ...settings },
    store,
    selectionStore: { peekDefaultModel: () => "selection-default" },
    activeGateway: gatewayFor("settings"),
    roleGateways: new RoleGatewayRegistry(
      () => ({ ...defaultSettings, provider: "llamacpp" }),
      () => gatewayFor("llamacpp")
    )
  } as unknown as ServingHost;
  return { ctx, store, gatewayFor };
}

// Earlier tests prime the models.dev cache against the real network; a body or a failure cooldown
// left behind would stand in for the mocked catalog of a later test.
beforeEach(() => resetModelsDevCatalogCache());

describe("pinIdleForkServing", () => {
  it("keeps the forked chat's provider and model when the session switches before the pass runs", () => {
    const { ctx, store, gatewayFor } = fixture();
    const serving = pinIdleForkServing(ctx, store, undefined);

    // Session switch: the store now holds chat B's hosted pick.
    store.beginSession({
      sessionId: "chat-b",
      modelPick: { provider: "openrouter", model: "hosted-model" }
    });

    expect(serving.gateway).toBe(gatewayFor("llamacpp"));
    expect(serving.modelId).toBe("qwen-local");
  });
});

describe("new-chat pick seed", () => {
  it("an empty settings.defaultModel falls back to the selection store's default", () => {
    const { ctx } = fixture({ defaultModel: "" });
    expect(appDefaultPickOf(ctx)).toEqual({ provider: "llamacpp", model: "selection-default" });
    expect(sessionPickOf(ctx, { activeModel: "legacy-only" })).toEqual({
      provider: "llamacpp",
      model: "selection-default"
    });
  });

  it("settings.defaultModel wins when set", () => {
    const { ctx } = fixture({ defaultModel: "qwen-local" });
    expect(appDefaultPickOf(ctx).model).toBe("qwen-local");
  });
});

describe("serving advisories", () => {
  it("judge the context setting only while it is the one in force", () => {
    const configured = (autoDetectContextLength: boolean) => {
      const { ctx, store } = fixture({ autoDetectContextLength, maxContextTokens: 65_536 });
      Object.assign(ctx, {
        contextWindowCache: { get: () => ({ contextTokens: 131_072, source: "llamacpp-props" }) }
      });
      return buildServingContext(ctx, store)?.configuredPromptTokens;
    };
    expect(configured(false)).toBe(65_536);
    expect(configured(true)).toBeUndefined();
  });
});

describe("context window meter", () => {
  /** A key-guarded local server: the window is only visible with the gateway's auth. */
  function guardedServing(
    discovered: { contextTokens: number; source: "provider-model" } | undefined
  ) {
    const gateway = {
      getEndpointUrl: () => "http://127.0.0.1:1235/v1",
      getProviderIdentity: () => "custom:splash",
      getProbeHeaders: () => ({ authorization: "Bearer key" })
    } as unknown as ProviderGateway;
    let cached: typeof discovered;
    const refresh = vi.fn(async (_url: string, _model: string, options?: { headers?: unknown }) => {
      if (options?.headers) cached = discovered;
      return cached;
    });
    const store = new AgentStore({ activeModel: "local/qwen" });
    store.beginSession({
      sessionId: "chat-a",
      modelPick: { provider: "custom:splash", model: "local/qwen" }
    });
    const ctx = {
      settings: { ...defaultSettings, provider: "custom:splash" },
      store,
      selectionStore: { peekDefaultModel: () => "local/qwen" },
      activeGateway: gateway,
      roleGateways: { gatewayForPick: () => gateway },
      contextWindowCache: {
        refresh,
        get: () => cached
      },
      reportError: vi.fn()
    } as unknown as ServingHost;
    return { ctx, store, refresh };
  }

  it("probes with the gateway's auth and shows the discovered window", async () => {
    const { ctx, store, refresh } = guardedServing({
      contextTokens: 160_000,
      source: "provider-model"
    });
    await refreshContextWindowMeter(ctx, store);
    expect(refresh).toHaveBeenCalledWith("http://127.0.0.1:1235/v1", "local/qwen", {
      force: false,
      provider: "custom:splash",
      headers: { authorization: "Bearer key" }
    });
    expect(store.getState().maxContextTokens).toBe(160_000);
    expect(store.getState().contextWindowSource).toBe("discovered");
  });

  it("marks the window as assumed when the server reports nothing", async () => {
    const { ctx, store } = guardedServing(undefined);
    await refreshContextWindowMeter(ctx, store);
    expect(store.getState().maxContextTokens).toBe(65_536);
    expect(store.getState().contextWindowSource).toBe("assumed");
  });

  it("a forced re-probe after an unnamed overflow updates the meter", async () => {
    const { ctx, store, refresh } = guardedServing({
      contextTokens: 160_000,
      source: "provider-model"
    });
    await prepareServingModel(ctx, store, "main", "local/qwen", { force: true });
    expect(refresh).toHaveBeenCalledWith("http://127.0.0.1:1235/v1", "local/qwen", {
      force: true,
      provider: "custom:splash",
      headers: { authorization: "Bearer key" }
    });
    expect(store.getState().contextWindowSource).toBe("discovered");
  });
});

describe("hosted window from models.dev", () => {
  const catalog = {
    zai: { models: { "glm-4.7": { id: "glm-4.7", limit: { context: 204_800 } } } },
    azure: { models: { "gpt-5.4": { id: "gpt-5.4", limit: { context: 400_000 } } } }
  };
  const fetchCatalog = () =>
    vi.fn(async (_url: string) => new Response(JSON.stringify(catalog), { status: 200 }));

  afterEach(() => {
    vi.unstubAllGlobals();
    resetModelsDevCatalogCache();
    resetServingModelDescriptors();
  });

  function serving(
    provider: string,
    model: string,
    endpoint: string,
    discovered?: { contextTokens: number; source: "provider-model" }
  ) {
    const gateway = {
      getEndpointUrl: () => endpoint,
      getProviderIdentity: () => provider
    } as unknown as ProviderGateway;
    const store = new AgentStore({ activeModel: model });
    store.beginSession({ sessionId: "chat-a", modelPick: { provider, model } });
    const ctx = {
      settings: { ...defaultSettings, provider },
      store,
      selectionStore: { peekDefaultModel: () => model },
      activeGateway: gateway,
      roleGateways: { gatewayForPick: () => gateway },
      contextWindowCache: { refresh: async () => discovered, get: () => discovered },
      reportError: vi.fn()
    } as unknown as ServingHost;
    return { ctx, store };
  }

  it("a family row's architecture maximum gives way to the provider's window", async () => {
    const fetchMock = fetchCatalog();
    vi.stubGlobal("fetch", fetchMock);
    const { ctx, store } = serving("zai", "glm-4.7", "https://api.example.test/v4");
    await refreshContextWindowMeter(ctx, store);
    expect(store.getState().maxContextTokens).toBe(204_800);
  });

  it("does not look up a self-hosted server that reported its window", async () => {
    const fetchMock = fetchCatalog();
    vi.stubGlobal("fetch", fetchMock);
    const { ctx, store } = serving("zai", "glm-4.7", "http://127.0.0.1:1235/v1", {
      contextTokens: 98_304,
      source: "provider-model"
    });
    await refreshContextWindowMeter(ctx, store);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(store.getState().maxContextTokens).toBe(98_304);
  });

  it("re-plans the window after a run once the endpoint reported the served model", async () => {
    vi.stubGlobal("fetch", fetchCatalog());
    const endpoint = "https://res.example.test/openai/v1";
    const { ctx, store } = serving("azure", "my-coder", endpoint);
    const stop = watchContextWindowMeter(ctx, store);
    store.setState((prev) => ({ ...prev, generating: true }));
    recordObservedServedModel(endpoint, "my-coder", "gpt-5.4-2026-03-05");
    store.setState((prev) => ({ ...prev, generating: false }));
    await vi.waitFor(() => expect(store.getState().maxContextTokens).toBe(400_000));
    stop();
  });
});

describe("send-path window probe", () => {
  const ENDPOINT = "https://api.example.test/v3";
  const MODEL = "hosted/model";
  const listing = { data: [{ id: MODEL, context_length: 131_072 }] };

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  /** A hosted server whose every `/models` answer takes `ms`; each call gets a fresh body. */
  function stubServer(ms: number) {
    const fetchMock = vi.fn(
      (_url: string, init?: { signal?: AbortSignal }) =>
        new Promise((resolve, reject) => {
          const timer = setTimeout(() => resolve({ ok: true, json: async () => listing }), ms);
          init?.signal?.addEventListener("abort", () => {
            clearTimeout(timer);
            reject(new Error("aborted"));
          });
        })
    );
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  function hostedSend() {
    const gateway = { getEndpointUrl: () => ENDPOINT } as unknown as ProviderGateway;
    const store = new AgentStore({ activeModel: MODEL });
    store.beginSession({
      sessionId: "chat-a",
      modelPick: { provider: "custom:hosted", model: MODEL }
    });
    const cache = new ContextWindowCache();
    const ctx = {
      settings: { ...defaultSettings, provider: "custom:hosted" },
      store,
      selectionStore: { peekDefaultModel: () => MODEL },
      activeGateway: gateway,
      roleGateways: { gatewayForPick: () => gateway },
      contextWindowCache: cache,
      reportError: vi.fn()
    } as unknown as ServingHost;
    return { ctx, store, cache };
  }

  /** Resolves with whether `promise` had settled after `ms` of fake time. */
  async function settledAfter(promise: Promise<unknown>, ms: number): Promise<boolean> {
    let settled = false;
    void promise.then(() => (settled = true));
    await vi.advanceTimersByTimeAsync(ms);
    return settled;
  }

  it("a slow server delays the send by the bound at most, and the probe still fills the cache", async () => {
    vi.useFakeTimers();
    stubServer(3_000);
    const { ctx, store, cache } = hostedSend();

    const send = prepareServingModel(ctx, store, "main", MODEL);
    expect(await settledAfter(send, SEND_PROBE_WAIT_MS)).toBe(true);
    expect(cache.get(ENDPOINT, MODEL)).toBeUndefined();

    await vi.advanceTimersByTimeAsync(3_000);
    expect(cache.get(ENDPOINT, MODEL)?.contextTokens).toBe(131_072);
    expect(ctx.reportError).not.toHaveBeenCalled();
  });

  it("a fast server is used on the same turn", async () => {
    vi.useFakeTimers();
    stubServer(5);
    const { ctx, store, cache } = hostedSend();

    const send = prepareServingModel(ctx, store, "main", MODEL);
    expect(await settledAfter(send, 5)).toBe(true);
    expect(cache.get(ENDPOINT, MODEL)?.contextTokens).toBe(131_072);
  });

  it("a forced re-probe waits for the fresh answer and updates the meter", async () => {
    vi.useFakeTimers();
    stubServer(3_000);
    const { ctx, store, cache } = hostedSend();

    const forced = prepareServingModel(ctx, store, "main", MODEL, { force: true });
    expect(await settledAfter(forced, SEND_PROBE_WAIT_MS)).toBe(false);
    expect(cache.get(ENDPOINT, MODEL)).toBeUndefined();

    expect(await settledAfter(forced, 2_000)).toBe(true);
    expect(cache.get(ENDPOINT, MODEL)?.contextTokens).toBe(131_072);
    expect(store.getState().contextWindowSource).toBe("discovered");
  });

  it("passes the bound on a send and none on a forced re-probe", async () => {
    const { ctx, store } = hostedSend();
    const refresh = vi.fn(async () => undefined);
    ctx.contextWindowCache = { refresh, get: () => undefined } as unknown as ContextWindowCache;

    await prepareServingModel(ctx, store, "main", MODEL);
    await prepareServingModel(ctx, store, "main", MODEL, { force: true });

    expect(refresh).toHaveBeenNthCalledWith(1, ENDPOINT, MODEL, {
      waitMs: SEND_PROBE_WAIT_MS,
      provider: "custom:hosted"
    });
    expect(refresh).toHaveBeenNthCalledWith(2, ENDPOINT, MODEL, {
      force: true,
      provider: "custom:hosted"
    });
  });
});

describe("serving another provider's model (a sub-agent pick)", () => {
  const SIDE_ENDPOINT = "https://side.example.test/v1";

  function twoProviders() {
    const { ctx, store, gatewayFor } = fixture();
    const side = {
      getEndpointUrl: () => SIDE_ENDPOINT,
      getProviderIdentity: () => "side"
    } as unknown as ProviderGateway;
    Object.assign(ctx.roleGateways, {
      gatewayForProvider: (id: string) => (id === "side" ? side : gatewayFor(id))
    });
    return { ctx, store };
  }

  it("probes the named provider's endpoint, not the chat's", async () => {
    const { ctx, store } = twoProviders();
    const refresh = vi.fn(async () => undefined);
    ctx.contextWindowCache = { refresh, get: () => undefined } as unknown as ContextWindowCache;
    ctx.reportError = vi.fn();

    await prepareServingModel(ctx, store, "subagent", "side-model", { provider: "side" });

    expect(refresh).toHaveBeenCalledWith(
      SIDE_ENDPOINT,
      "side-model",
      expect.objectContaining({ provider: "side" })
    );
  });

  it("sizes the prompt budget from the pick's own window", () => {
    const { ctx, store } = twoProviders();
    const get = vi.fn((baseUrl: string) =>
      baseUrl === SIDE_ENDPOINT
        ? { contextTokens: 20_000, source: "server" }
        : { contextTokens: 100_000, source: "server" }
    );
    ctx.contextWindowCache = { get } as unknown as ContextWindowCache;
    ctx.settings = { ...ctx.settings, maxContextTokens: 1_000_000 };

    const side = resolveMaxPromptTokens(ctx, store, { provider: "side", model: "side-model" });
    expect(get).toHaveBeenCalledWith(SIDE_ENDPOINT, "side-model");
    expect(side).toBeLessThan(20_000);
  });
});
