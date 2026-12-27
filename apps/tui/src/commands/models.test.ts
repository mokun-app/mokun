import { describe, expect, it } from "vitest";

import { settle, testHost } from "../test-support/host.js";
import { holdsSecret, simpleSettings } from "./index.js";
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
    expect(host.top().options.items.map((item) => [item.label, item.hint])).toEqual([
      ["Aus", ""],
      ["Hoch", "in use"]
    ]);
    await host.pick("Hoch");
    expect(host.calls.at(-1)).toEqual(["setChatThinkingMode", { mode: "high" }]);
  });
});

describe("settings writes", () => {
  const stored = {
    provider: "lab",
    fontScale: 2,
    customInstructions: "a\tb",
    customProviders: [{ id: "extra", baseUrl: "http://x.test" }]
  };

  it("sends the whole object when a provider is chosen, untouched apart from it", async () => {
    const host = testHost({
      getSettings: stored,
      listProviders: { providers: [{ id: "depot", name: "Depot" }] }
    });
    await command("connect").run(host.app, "");
    await host.pick("Depot");
    await host.pick("Use this provider");
    await settle();
    expect(host.calls.find(([method]) => method === "updateSettings")?.[1]).toEqual({
      settings: { ...stored, provider: "depot" }
    });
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

describe("/settings", () => {
  it("hides the runtime's secret fields and their derived keys, not look-alikes", () => {
    const secrets = [
      "openAiApiKey",
      "providerApiKey:depot",
      "customProviderApiKey:extra",
      "customProvider:extra:apiKey"
    ];
    expect(secrets.map(holdsSecret)).toEqual([true, true, true, true]);
    expect(
      simpleSettings({
        openAiApiKey: "k",
        "providerApiKey:depot": "k",
        maxOutputTokens: 4,
        customProviderBaseUrl: "mirror"
      })
    ).toEqual([["maxOutputTokens", 4]]);
  });
});
