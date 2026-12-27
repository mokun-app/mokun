import { describe, expect, it, vi } from "vitest";
import type { LocalServer } from "./local-servers.js";
import {
  adoptLocalServer,
  connectLocalServer,
  enableCheckedModels,
  fetchProviderModels,
  registerProvider,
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

describe("without the stored settings", () => {
  const slot = { id: "s1", name: "Finch", baseUrl: "http://127.0.0.1:9/v1" };
  const server = {
    kind: "lmstudio",
    label: "LM Studio",
    baseUrl: "http://127.0.0.1:1234/v1",
    models: ["m1"]
  } as unknown as LocalServer;
  const entry = { id: "openai", keyedCredentials: true, defaultBaseUrl: "" };
  it.each<[string, (p: ProviderSetupPorts) => Promise<unknown>]>([
    ["a key", (p) => storeProviderKey(p, entry, "k")],
    ["a provider", (p) => registerProvider(p, entry)],
    ["models", (p) => enableCheckedModels(p, "openai", ["m1"], new Set(["m1"]), "m1")],
    ["a server slot", (p) => saveServerSlot(p, slot)],
    ["a removal", (p) => removeServerSlot(p, "custom:s1", true)],
    ["a found server", (p) => connectLocalServer(p, server, false)]
  ])("saves nothing for %s and says so", async (_what, step) => {
    const save = vi.fn(async () => {});
    const clear = vi.fn(async () => {});
    const set = vi.fn(async () => {});
    const p = ports({
      settings: { load: async () => null, save },
      credentials: { status: async () => [], set, clear }
    });
    await expect(step(p)).rejects.toThrow(/settings record/);
    expect(save).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
    expect(clear).not.toHaveBeenCalled();
    expect(p.chooseModel).not.toHaveBeenCalled();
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

  it("adds a slot for an unknown server, enables every model and makes the first live", async () => {
    const p = ports();
    const picked = await adoptLocalServer(p, found({}));
    const record = await p.settings.load();
    const slot = (record?.customProviders as Array<{ id: string; baseUrl: string }>)[0];
    expect(picked).toEqual({ providerId: `custom:${slot?.id}`, model: "alpha-7b" });
    expect(slot?.baseUrl).toBe("http://127.0.0.1:8000/v1");
    expect(record?.enabledModels).toEqual([
      { provider: `custom:${slot?.id}`, model: "alpha-7b" },
      { provider: `custom:${slot?.id}`, model: "beta-13b" }
    ]);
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

  it("connects beside a running model: all enabled, the chat model kept and still live", async () => {
    const p = ports();
    await p.settings.save({ provider: "openai", defaultModel: "gpt-test" }, {});
    const id = await connectLocalServer(p, found({}), false);
    expect((await p.settings.load())?.enabledModels).toEqual([
      { provider: "openai", model: "gpt-test" },
      { provider: id, model: "alpha-7b" },
      { provider: id, model: "beta-13b" }
    ]);
    expect(p.chooseModel).not.toHaveBeenCalled();
  });

  it("keeps a model's name and limits when its server is used again", async () => {
    const p = ports();
    const named = { provider: "lmstudio", model: "alpha-7b", label: "Mine", contextTokens: 8192 };
    await p.settings.save({ enabledModels: [named] }, {});
    await adoptLocalServer(p, found({ configuredProviderId: "lmstudio", kind: "lmstudio" }));
    expect((await p.settings.load())?.enabledModels).toEqual([
      named,
      { provider: "lmstudio", model: "beta-13b" }
    ]);
  });

  it("does nothing for a server without a model", async () => {
    const p = ports();
    expect(await adoptLocalServer(p, found({ models: [] }))).toBeNull();
    expect(p.chooseModel).not.toHaveBeenCalled();
  });
});
