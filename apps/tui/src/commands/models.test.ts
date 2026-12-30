import { describe, expect, it } from "vitest";

import { settingsPatchBetween } from "../../../tauri-gui/src/features/settings/settings-patch.js";
import { settle, testHost } from "../test-support/host.js";
import { modelCommands, withCredential } from "./models.js";

const command = (name: string) => modelCommands.find((entry) => entry.name === name)!;

describe("/effort", () => {
  it("lists the runtime's levels by their labels and sends the id", async () => {
    const host = testHost(
      {
        getThinkingVariants: {
          controllable: true,
          levels: [
            { id: "off", label: "Aus" },
            { id: "high", label: "Hoch" }
          ],
          defaultLevelId: "off"
        }
      },
      { models: { activeModel: "m-1", activeProvider: "lab", chatThinkingEffective: "high" } }
    );
    await command("effort").run(host.app, "");
    expect(host.top().options.items.map((item) => [item.label, item.current])).toEqual([
      ["Aus", false],
      ["Hoch", true]
    ]);
    await host.pick("Hoch");
    expect(host.calls.at(-1)).toEqual(["setChatThinkingMode", { mode: "high" }]);
  });
});

describe("local servers", () => {
  const servers = [
    { kind: "lmstudio", name: "LM Studio", baseUrl: "http://127.0.0.1:1234/v1", models: ["m-1"] },
    { kind: "vllm", name: "vLLM", baseUrl: "http://127.0.0.1:8000/v1", models: ["m-2"] }
  ];
  const choose = async (name: string) => {
    const host = testHost({
      listProviders: { providers: [{ id: "lmstudio", name: "LM Studio" }] },
      discoverLocalServers: { servers }
    });
    await command("connect").run(host.app, "");
    const { options } = host.top();
    options.keys!.find((entry) => entry.key === "ctrl+l")!.run(options.items[0]!, 0);
    await settle();
    await host.pick(name);
    await settle();
    return JSON.stringify(host.calls.filter(([method]) => method === "patchSettings"));
  };

  it("makes a known server the provider", async () => {
    expect(await choose("LM Studio")).toContain('"provider":"lmstudio"');
  });

  it("enters any other one as the custom provider's address", async () => {
    const written = await choose("vLLM");
    expect(written).toContain('"provider":"custom"');
    expect(written).toContain("http://127.0.0.1:8000/v1");
  });
});

describe("a new key", () => {
  const start = async (tested: Record<string, unknown>) => {
    const host = testHost({
      getSettings: {},
      testConnection: tested,
      listProviders: {
        providers: [
          {
            id: "depot",
            name: "Depot",
            credentialFields: [{ kind: "apiKey", secret: true, setting: "depotApiKey" }]
          }
        ]
      }
    });
    await command("connect").run(host.app, "");
    await host.pick("Depot");
    await host.pick("Set API key");
    const field = host.boxes.at(-1) as { handleInput(data: string): void };
    for (const key of ["k", "1", "\r"]) field.handleInput(key);
    await settle();
    await settle();
    return host;
  };

  it("is tried and leads to the models", async () => {
    const host = await start({ success: true });
    expect(host.calls).toContainEqual(["testConnection", { provider: "depot" }]);
    expect(host.boxes).toHaveLength(1);
    expect(host.top().options.title).toBe("Model");
  });

  it("says why when the provider refuses it", async () => {
    const host = await start({ success: false, error: "Key refused" });
    expect(host.app.notice).toBe("Key refused");
    expect(host.top().options.title).toBe("Depot");
  });
});

describe("settings writes", () => {
  const stored = {
    provider: "lab",
    fontScale: 2,
    customInstructions: "a\tb",
    customProviders: [{ id: "extra", baseUrl: "http://x.test" }]
  };

  const connect = async (answers: Record<string, unknown> = {}) => {
    const host = testHost({
      getSettings: stored,
      listProviders: {
        providers: [
          {
            id: "depot",
            name: "Depot",
            credentialFields: [
              { kind: "baseUrl", setting: "map:providerBaseUrls:depot" },
              { kind: "baseUrl", setting: "customProviderBaseUrl" }
            ]
          }
        ]
      },
      ...answers
    });
    await command("connect").run(host.app, "");
    await host.pick("Depot");
    return host;
  };
  const writes = (calls: Array<[string, unknown]>) =>
    calls.filter(([method]) => /^(update|patch)Settings$|^getSettings$/.test(method));

  it("patches only the provider, without reading the settings", async () => {
    const host = await connect();
    await host.pick("Use this provider");
    await settle();
    expect(writes(host.calls)).toEqual([["patchSettings", { patch: { provider: "depot" } }]]);
  });

  it("writes the whole object for a runtime without patches", async () => {
    const host = await connect({ patchSettings: { unknownMethod: true } });
    await host.pick("Use this provider");
    await settle();
    expect(writes(host.calls).at(-1)).toEqual([
      "updateSettings",
      { settings: { ...stored, provider: "depot" } }
    ]);
  });

  it("addresses a credential by its map entry or slot", () => {
    const patch = (setting: string) =>
      settingsPatchBetween({}, withCredential({}, setting, "http://y.test"));
    expect(patch("map:providerBaseUrls:depot")).toEqual({
      providerBaseUrls: { depot: "http://y.test" }
    });
    expect(patch("customProviderBaseUrl")).toEqual({
      customProviders: { default: { baseUrl: "http://y.test" } }
    });
    expect(patch("azureEndpoint")).toEqual({ azureEndpoint: "http://y.test" });
  });

  it("puts a credential into its map or slot and keeps the rest", () => {
    expect(withCredential(stored, "map:providerBaseUrls:depot", "http://y.test")).toEqual({
      ...stored,
      providerBaseUrls: { depot: "http://y.test" }
    });
    expect(withCredential(stored, "customProviderBaseUrl", "http://z.test")).toEqual({
      ...stored,
      customProviders: [...stored.customProviders, { id: "default", baseUrl: "http://z.test" }]
    });
  });
});
