import { defaultSettings, ModelDiscoveryService, ReasoningCapabilityCache } from "@mokun/runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import {
  createServingProbeCaches,
  ensureReasoningCapability,
  lookupReasoningCapability,
  unavailableModelsFor,
  wireModelCatalog
} from "./model-catalog-wiring.js";
import { refreshContextWindowMeter } from "@mokun/runtime";

vi.mock("@mokun/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@mokun/runtime")>()),
  gatewayForRoleIn: vi.fn(() => undefined),
  mainConnectionOf: vi.fn(() => ({ baseUrl: "http://127.0.0.1:1234/v1", apiKey: "" })),
  refreshContextWindowMeter: vi.fn(async () => undefined)
}));

const URL_OF = "https://api.example.test/v1";

/** A gateway that lists `ids` live, or fails like a server that is down. */
function gatewayListing(ids: string[] | Error) {
  let fetchedAt = 0;
  return {
    calls: 0,
    getEndpointUrl: () => URL_OF,
    knownModelCatalog: () => (fetchedAt ? { ids: [], fetchedAt } : undefined),
    async listModels() {
      this.calls += 1;
      if (ids instanceof Error) throw ids;
      fetchedAt = Date.now();
      return ids.map((id) => ({ id }));
    }
  };
}

function hostWith(gateway: ReturnType<typeof gatewayListing>, autoRefreshModels = true) {
  const broadcastState = vi.fn();
  const refresh = vi.fn(async () => undefined);
  const onChange = vi.fn();
  const ctx = {
    settings: { ...defaultSettings, provider: "custom", autoRefreshModels },
    store: { getState: () => ({ activeModel: "chat-model" }) },
    availableModels: ["chat-model"],
    ipcServer: { broadcastState },
    activeGateway: gateway,
    reasoningCapabilityCache: { refresh, onChange },
    modelDiscovery: new ModelDiscoveryService({
      resolveGateway: () => gateway as never,
      defaultProvider: () => "custom"
    })
  } as unknown as GuiRuntimeContext;
  return { ctx, broadcastState, refresh, onChange };
}

async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("wireModelCatalog", () => {
  beforeEach(() => vi.mocked(refreshContextWindowMeter).mockClear());

  it("lists the catalog and runs the serving probes after a live listing", async () => {
    const { ctx, broadcastState, refresh } = hostWith(gatewayListing(["m1", "m2"]));
    wireModelCatalog(ctx)();
    await settle();

    expect(ctx.availableModels).toEqual(["chat-model", "m1", "m2"]);
    expect(broadcastState).toHaveBeenCalled();
    expect(refresh).toHaveBeenCalled();
    expect(refreshContextWindowMeter).toHaveBeenCalled();
  });

  it("runs no probes against a provider that did not list", async () => {
    const { ctx, refresh } = hostWith(gatewayListing(new Error("connection refused")));
    wireModelCatalog(ctx)();
    await settle();

    expect(ctx.availableModels).toEqual(["chat-model"]);
    expect(refresh).not.toHaveBeenCalled();
    expect(refreshContextWindowMeter).not.toHaveBeenCalled();
  });

  it("fetches nothing at start when automatic refresh is off", async () => {
    const gateway = gatewayListing(["m1"]);
    const { ctx } = hostWith(gateway, false);
    wireModelCatalog(ctx)();
    await settle();

    expect(gateway.calls).toBe(0);
    expect(ctx.availableModels).toEqual(["chat-model"]);
  });

  it("runs the probes from a fresh cached catalog when nothing is due", async () => {
    const gateway = gatewayListing(["m1"]);
    const { ctx, refresh } = hostWith(gateway);
    await ctx.modelDiscovery.discover();
    refresh.mockClear();
    vi.mocked(refreshContextWindowMeter).mockClear();
    gateway.calls = 0;

    wireModelCatalog(ctx)();
    await settle();

    expect(gateway.calls).toBe(0);
    expect(refresh).toHaveBeenCalled();
    expect(refreshContextWindowMeter).toHaveBeenCalled();
  });

  it("runs the probes from the cache when automatic refresh is off", async () => {
    const gateway = gatewayListing(["m1"]);
    const { ctx, refresh } = hostWith(gateway, false);
    await ctx.modelDiscovery.discover();
    refresh.mockClear();

    wireModelCatalog(ctx)();
    await settle();

    expect(refresh).toHaveBeenCalled();
  });

  it("skips the probes when the cached provider is unreachable", async () => {
    const gateway = gatewayListing(["m1"]);
    const { ctx, refresh } = hostWith(gateway, false);
    await ctx.modelDiscovery.discover();
    refresh.mockClear();
    gateway.listModels = async () => {
      throw new Error("connection refused");
    };
    await ctx.modelDiscovery.discover();
    vi.mocked(refreshContextWindowMeter).mockClear();

    wireModelCatalog(ctx)();
    await settle();

    expect(refresh).not.toHaveBeenCalled();
    expect(refreshContextWindowMeter).not.toHaveBeenCalled();
  });

  it("does not fetch again on a second client connect while the catalog is fresh", async () => {
    const gateway = gatewayListing(["m1"]);
    const { ctx } = hostWith(gateway);
    const start = wireModelCatalog(ctx);
    start();
    await settle();
    start();
    await settle();

    expect(gateway.calls).toBe(1);
  });

  it("follows an explicit refresh of the settings provider", async () => {
    const gateway = gatewayListing(["m1"]);
    const { ctx, broadcastState } = hostWith(gateway);
    wireModelCatalog(ctx);

    await ctx.modelDiscovery.discover({ trigger: "explicit" });

    expect(ctx.availableModels).toEqual(["chat-model", "m1"]);
    expect(broadcastState).toHaveBeenCalled();
  });
});

describe("createServingProbeCaches", () => {
  it("lets both probe caches read the catalog owner's listing before fetching", async () => {
    const gateway = gatewayListing(["m1"]);
    const { ctx } = hostWith(gateway);
    await ctx.modelDiscovery.discover();
    createServingProbeCaches(ctx);
    const fetchImpl = vi.fn(async (_url: string) => ({ ok: false, json: async () => ({}) }));

    await ctx.reasoningCapabilityCache.refresh(URL_OF, { fetchImpl });
    await ctx.contextWindowCache.refresh(URL_OF, "m1", { fetchImpl });

    // Native LM Studio and sibling-root probes still run; the listing itself is not fetched.
    const fetched = fetchImpl.mock.calls.map(([url]) => String(url));
    expect(fetched).not.toContain(`${URL_OF}/models`);
  });
});

describe("reasoning capability of a model the server loaded after start", () => {
  const splash27b = {
    id: "local/Swift-Qwen3.8-27B-Q4_K_L",
    reasoning_efforts: ["none", "low", "medium", "xhigh"],
    default_reasoning_effort: "xhigh"
  };

  afterEach(() => vi.unstubAllGlobals());

  function hostWithRealCache() {
    const { ctx, broadcastState } = hostWith(gatewayListing(["m1"]));
    (ctx as { reasoningCapabilityCache: ReasoningCapabilityCache }).reasoningCapabilityCache =
      new ReasoningCapabilityCache();
    return { ctx, broadcastState };
  }

  function serverAnswering(models: unknown[]) {
    const fetchMock = vi.fn(async (_url: string) => ({
      ok: true,
      json: async () => ({ data: models })
    }));
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  it("a send fills the capability before it reads it, and the clients are told", async () => {
    const { ctx, broadcastState } = hostWithRealCache();
    wireModelCatalog(ctx);
    const fetchMock = serverAnswering([splash27b]);

    await ensureReasoningCapability(ctx, ctx.store, splash27b.id);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(
      ctx.reasoningCapabilityCache.get(splash27b.id, "http://127.0.0.1:1234/v1")?.allowedOptions
    ).toEqual(["none", "low", "medium", "xhigh"]);
    expect(broadcastState).toHaveBeenCalled();
  });

  it("a client lookup that misses probes once and the next lookup has the levels", async () => {
    const { ctx, broadcastState } = hostWithRealCache();
    // The start-up probe meets a server that has not loaded the model yet.
    const fetchMock = serverAnswering([{ id: "m1" }]);
    wireModelCatalog(ctx)();
    await settle();
    broadcastState.mockClear();
    fetchMock.mockClear();
    fetchMock.mockImplementation(async () => ({
      ok: true,
      json: async () => ({ data: [splash27b] })
    }));

    expect(lookupReasoningCapability(ctx, splash27b.id)).toBeUndefined();
    expect(lookupReasoningCapability(ctx, splash27b.id)).toBeUndefined();
    await settle();

    expect(lookupReasoningCapability(ctx, splash27b.id)?.defaultOption).toBe("xhigh");
    const declaredFetches = fetchMock.mock.calls.filter(
      ([url]) => url === "http://127.0.0.1:1234/v1/models"
    );
    expect(declaredFetches).toHaveLength(1);
    expect(broadcastState).toHaveBeenCalled();
  });

  it("a runtime nobody connected to probes nothing on a lookup", async () => {
    const { ctx } = hostWithRealCache();
    const fetchMock = serverAnswering([splash27b]);

    expect(lookupReasoningCapability(ctx, splash27b.id)).toBeUndefined();
    await settle();

    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("checked models of several providers", () => {
  function multiHost(autoRefreshModels = true) {
    const gateways = {
      lmstudio: gatewayListing(["local-a"]),
      openrouter: gatewayListing(["acme/alpha", "acme/beta:free"])
    };
    const ctx = {
      settings: {
        ...defaultSettings,
        provider: "lmstudio",
        autoRefreshModels,
        enabledModels: [
          { provider: "lmstudio", model: "local-gone" },
          { provider: "openrouter", model: "acme/alpha:nitro" },
          { provider: "openrouter", model: "acme/retired:free" },
          { provider: "openrouter", model: "acme/beta:free" }
        ]
      },
      store: { getState: () => ({ activeProvider: "openrouter", activeModel: "acme/beta:free" }) },
      availableModels: [],
      ipcServer: { broadcastState: vi.fn() },
      activeGateway: gateways.lmstudio,
      reasoningCapabilityCache: { refresh: vi.fn(async () => undefined), onChange: vi.fn() },
      modelDiscovery: new ModelDiscoveryService({
        resolveGateway: (provider) => gateways[provider as keyof typeof gateways] as never,
        defaultProvider: () => "lmstudio"
      })
    } as unknown as GuiRuntimeContext;
    return { ctx, gateways };
  }

  it("validates only providers whose listing can decide, then hides what they dropped", async () => {
    const { ctx, gateways } = multiHost();
    expect(unavailableModelsFor(ctx)).toEqual([]);

    wireModelCatalog(ctx)();
    await settle();

    // The local server is the default provider's own revalidation; its listing proves nothing.
    expect(gateways.openrouter.calls).toBe(1);
    expect(unavailableModelsFor(ctx)).toEqual([
      { provider: "openrouter", model: "acme/retired:free" }
    ]);
  });

  it("never hides the model the focused chat is on", async () => {
    const { ctx } = multiHost();
    const onRetired = {
      ...ctx,
      store: {
        getState: () => ({ activeProvider: "openrouter", activeModel: "acme/retired:free" })
      }
    } as unknown as GuiRuntimeContext;
    wireModelCatalog(ctx)();
    await settle();

    expect(unavailableModelsFor(onRetired)).toEqual([]);
  });

  it("fetches no other provider when automatic refresh is off, and hides nothing", async () => {
    const { ctx, gateways } = multiHost(false);
    wireModelCatalog(ctx)();
    await settle();

    expect(gateways.openrouter.calls).toBe(0);
    expect(unavailableModelsFor(ctx)).toEqual([]);
  });

  it("does not fetch again on a second connect while the listing is fresh", async () => {
    const { ctx, gateways } = multiHost();
    const connect = wireModelCatalog(ctx);
    connect();
    await settle();
    connect();
    await settle();

    expect(gateways.openrouter.calls).toBe(1);
  });
});
