import { describe, expect, it, vi } from "vitest";
import type { LocalServer } from "./local-servers.js";
import {
  adoptLocalServer,
  enableCheckedModels,
  fetchProviderModels,
  removeServerSlot,
  saveServerSlot,
  storeProviderKey,
  withCheckedModels,
  type ProviderSetupPorts
} from "./provider-key-setup.js";

function ports(overrides: Partial<ProviderSetupPorts> = {}): ProviderSetupPorts {
  let record: Record<string, unknown> = { theme: "dark" };
  return {
    settings: {
      load: async () => record,
      save: async (next) => {
        record = next;
      }
    },
    providers: {
      test: async () => ({ success: true, models: ["m1", "m2"] }),
      getModels: async () => ({ models: ["g1"] })
    },
    credentials: { status: async () => [], set: vi.fn(async () => {}), clear: async () => {} },
    syncToRuntime: vi.fn(async () => {}),
    chooseModel: vi.fn(async () => true),
    ...overrides
  };
}

describe("withCheckedModels", () => {
  it("replaces only the fetched models of that provider", () => {
    const record = {
      enabledModels: [
        { provider: "openai", model: "a" },
        { provider: "openai", model: "stale-unlisted" },
        { provider: "anthropic", model: "x" }
      ]
    };
    const next = withCheckedModels(record, "openai", ["a", "b", "c"], new Set(["b"]));
    expect(next.enabledModels).toEqual([
      { provider: "openai", model: "stale-unlisted" },
      { provider: "anthropic", model: "x" },
      { provider: "openai", model: "b" }
    ]);
  });
});

describe("storeProviderKey", () => {
  it("registers a catalog provider, stores the key and syncs the runtime", async () => {
    const p = ports();
    await storeProviderKey(
      p,
      { id: "openai", keyedCredentials: true, defaultBaseUrl: "" },
      " sk-1 "
    );
    expect((await p.settings.load())?.providerApiKeys).toEqual({ openai: "" });
    expect(p.credentials?.set).toHaveBeenCalledWith(expect.any(String), "sk-1");
    expect(p.syncToRuntime).toHaveBeenCalled();
  });

  it("fails without a credential store", async () => {
    await expect(
      storeProviderKey(ports({ credentials: null }), { id: "openai", defaultBaseUrl: "" }, "k")
    ).rejects.toThrow();
  });
});

describe("fetchProviderModels", () => {
  it("uses the connection test's models, else a plain fetch, else reports the error", async () => {
    expect(await fetchProviderModels(ports(), "openai")).toEqual({ models: ["m1", "m2"] });
    const empty = ports({
      providers: {
        test: async () => ({ success: true }),
        getModels: async () => ({ models: ["g1"] })
      }
    });
    expect(await fetchProviderModels(empty, "openai")).toEqual({ models: ["g1"] });
    const failing = ports({
      providers: {
        test: async () => ({ success: false, error: "bad key" }),
        getModels: async () => ({ models: [] })
      }
    });
    expect(await fetchProviderModels(failing, "openai")).toEqual({ models: [], error: "bad key" });
  });
});

describe("enableCheckedModels", () => {
  it("saves the checklist and makes the first checked model live", async () => {
    const p = ports();
    await enableCheckedModels(p, "openai", ["m1", "m2"], new Set(["m2"]), "m2");
    expect((await p.settings.load())?.enabledModels).toEqual([{ provider: "openai", model: "m2" }]);
    expect(p.chooseModel).toHaveBeenCalledWith("m2", "openai");
  });
});

describe("saveServerSlot and removeServerSlot", () => {
  it("stores the slot, then takes it back with its key", async () => {
    const p = ports();
    const clear = vi.fn(async () => {});
    p.credentials = { status: async () => [], set: async () => {}, clear };
    expect(
      await saveServerSlot(p, { id: "s1", name: "Lab", baseUrl: "http://10.0.0.5:8000/v1" })
    ).toBe("custom:s1");
    expect((await p.settings.load())?.customProviders).toEqual([
      { id: "s1", name: "Lab", baseUrl: "http://10.0.0.5:8000/v1" }
    ]);
    await removeServerSlot(p, "custom:s1", true);
    expect((await p.settings.load())?.customProviders).toEqual([]);
    expect(clear).toHaveBeenCalledTimes(1);
    expect(p.syncToRuntime).toHaveBeenCalledTimes(2);
  });
});

describe("adoptLocalServer", () => {
  const found = (overrides: Partial<LocalServer>): LocalServer => ({
    kind: "vllm",
    name: "vLLM",
    baseUrl: "http://127.0.0.1:8000/v1",
    always: false,
    status: "running",
    models: ["alpha-7b", "beta-13b"],
    ...overrides
  });

  it("adds a slot for an unknown server and makes its first model live", async () => {
    const p = ports();
    const picked = await adoptLocalServer(p, found({}));
    const record = await p.settings.load();
    const slot = (record?.customProviders as Array<{ id: string; baseUrl: string }>)[0];
    expect(picked).toEqual({ providerId: `custom:${slot?.id}`, model: "alpha-7b" });
    expect(slot?.baseUrl).toBe("http://127.0.0.1:8000/v1");
    expect(record?.enabledModels).toEqual([{ provider: `custom:${slot?.id}`, model: "alpha-7b" }]);
    expect(p.chooseModel).toHaveBeenCalledWith("alpha-7b", `custom:${slot?.id}`);
  });

  it("uses the configured provider as is, and adds no second slot on a repeat", async () => {
    const p = ports();
    await adoptLocalServer(p, found({ configuredProviderId: "lmstudio", kind: "lmstudio" }));
    expect((await p.settings.load())?.customProviders).toBeUndefined();
    await adoptLocalServer(p, found({}));
    await adoptLocalServer(p, found({}));
    expect((await p.settings.load())?.customProviders).toHaveLength(1);
  });

  it("does nothing for a server without a model", async () => {
    const p = ports();
    expect(await adoptLocalServer(p, found({ models: [] }))).toBeNull();
    expect(p.chooseModel).not.toHaveBeenCalled();
  });
});
