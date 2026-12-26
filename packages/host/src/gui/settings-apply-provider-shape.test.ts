import { loadGlobalProviderSettings, resolveCustomSlot } from "@mokun/runtime";
import { describe, expect, it } from "vitest";

import { createSettingsUpdater } from "./settings-apply.js";
import { createSessionHostFixture, GatedGateway } from "./test-support/session-host-fixture.js";

function updaterFixture() {
  const { ctx } = createSessionHostFixture(new GatedGateway(() => ({ content: "ok" })));
  ctx.projectKnowledgeIndex = undefined;
  ctx.webSearchOptionsFromSettings = () => ({}) as never;
  ctx.docsyncController = { toggleEnabled: () => {} } as never;
  ctx.skillService = { setEnabled: () => {} } as never;
  const host = new Proxy(ctx, {
    get: (target, key, receiver) =>
      key in target ? Reflect.get(target, key, receiver) : () => undefined
  });
  return { ctx, updater: createSettingsUpdater(host) };
}

describe("a settings write for the default custom provider", () => {
  it("takes the nested shape: the default slot carries the address", async () => {
    const { ctx, updater } = updaterFixture();
    const { customProviderBaseUrl: _url, customProviderApiKey: _key, ...base } = ctx.settings;
    await updater.applySettingsUpdate({
      ...base,
      customProviders: [
        { id: "default", name: "Custom", baseUrl: "https://llm.example.invalid/v1" }
      ]
    });
    expect(resolveCustomSlot(ctx.settings, "custom")?.baseUrl).toBe(
      "https://llm.example.invalid/v1"
    );
    const stored = loadGlobalProviderSettings(ctx.configDir);
    expect(stored.customProviders?.[0]?.baseUrl).toBe("https://llm.example.invalid/v1");
  });

  it("still takes the flat fields of an older client", async () => {
    const { ctx, updater } = updaterFixture();
    await updater.applySettingsUpdate({
      ...ctx.settings,
      customProviderBaseUrl: "https://older.example.invalid/v1",
      customProviderApiKey: "sk-test-flat"
    });
    const slot = resolveCustomSlot(ctx.settings, "custom");
    expect(slot?.baseUrl).toBe("https://older.example.invalid/v1");
    expect(slot?.apiKey).toBe("sk-test-flat");
  });
});
