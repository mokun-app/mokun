// The Providers list after a save: its order, the live model that must stay runnable, and removal.
import { describe, expect, it } from "vitest";

import type { AppSettings } from "@mokun/runtime";

import { connectedProvidersFor } from "./connected-providers-wiring.js";
import { settingsIpcDeps } from "./ipc-deps-settings.js";
import { modelChoicesFor } from "./model-catalog-wiring.js";
import { createSettingsUpdater } from "./settings-apply.js";
import { createSessionHostFixture, GatedGateway } from "./test-support/session-host-fixture.js";

function setup(overrides: Partial<AppSettings>) {
  const { ctx } = createSessionHostFixture(new GatedGateway(() => ({ content: "ok" })));
  ctx.projectKnowledgeIndex = undefined;
  ctx.webSearchOptionsFromSettings = () => ({}) as never;
  ctx.docsyncController = { toggleEnabled: () => {} } as never;
  ctx.skillService = { setEnabled: () => {} } as never;
  ctx.settings = {
    ...ctx.settings,
    provider: "ollama",
    defaultModel: "llama3.2",
    openAiApiKey: "sk-test",
    enabledModels: [
      { provider: "ollama", model: "llama3.2" },
      { provider: "openai", model: "gpt-test" },
      { provider: "custom:studio", model: "qwen-27b" }
    ],
    customProviders: [{ id: "studio", name: "Studio box", baseUrl: "http://10.0.0.5:8080/v1" }],
    providerOrder: ["ollama", "openai", "custom:studio"],
    ...overrides
  };
  const host = new Proxy(ctx, {
    get: (target, key, receiver) =>
      key in target ? Reflect.get(target, key, receiver) : () => undefined
  });
  const updater = createSettingsUpdater(host);
  return { ctx: host, updater, deps: settingsIpcDeps(host, updater) };
}

describe("the live model after a settings save", () => {
  it("moves to the first unpaused checked model when its key goes missing", async () => {
    const { ctx, updater } = setup({ provider: "openai", defaultModel: "gpt-test" });

    await updater.applySettingsUpdate({ ...ctx.settings, openAiApiKey: "" });

    expect(ctx.settings).toMatchObject({ provider: "ollama", defaultModel: "llama3.2" });
    expect(ctx.settings.enabledModels).toHaveLength(3);
    expect(modelChoicesFor(ctx).find((choice) => choice.provider === "openai")?.paused).toBe(
      "needsKey"
    );
  });

  it("keeps a live model that still runs and the order a client round-trips", async () => {
    const { ctx, updater } = setup({});
    const { providerOrder: _dropped, ...withoutOrder } = ctx.settings;

    await updater.applySettingsUpdate({ ...(withoutOrder as AppSettings) });

    expect(ctx.settings).toMatchObject({ provider: "ollama", defaultModel: "llama3.2" });
    expect(ctx.settings.providerOrder).toEqual(["ollama", "openai", "custom:studio"]);
  });

  it("appends a newly set-up provider and the list reports its credential", async () => {
    const { ctx, updater } = setup({});

    await updater.applySettingsUpdate({
      ...ctx.settings,
      groqApiKey: "gsk_test"
    });

    expect(connectedProvidersFor(ctx).map((row) => row.provider)).toEqual([
      "ollama",
      "openai",
      "custom:studio",
      "groq"
    ]);
    expect(connectedProvidersFor(ctx).find((row) => row.provider === "groq")).toMatchObject({
      kind: "apiKey",
      credential: "ok",
      enabledModelCount: 0,
      isLive: false
    });
  });
});

describe("removeProvider", () => {
  it("drops the provider's models and list entry and names the model chats moved to", async () => {
    const { ctx, deps } = setup({});

    const result = await deps.removeProvider!("ollama");

    expect(result).toEqual({ switchedTo: { provider: "openai", model: "gpt-test" } });
    expect(ctx.settings.enabledModels?.map((entry) => entry.provider)).toEqual([
      "openai",
      "custom:studio"
    ]);
    expect(ctx.settings.providerOrder).toEqual(["openai", "custom:studio"]);
    expect(ctx.settings).toMatchObject({ provider: "openai", defaultModel: "gpt-test" });
  });

  it("reports no switch when chats do not run on the removed provider, and removes a slot", async () => {
    const { ctx, deps } = setup({});

    expect(await deps.removeProvider!("custom:studio")).toEqual({ switchedTo: null });
    expect(ctx.settings.customProviders).toEqual([]);
    expect(connectedProvidersFor(ctx).map((row) => row.provider)).toEqual(["ollama", "openai"]);
  });

  it("forgets the key the runtime holds, so the provider does not come back", async () => {
    const { ctx, deps } = setup({});

    await deps.removeProvider!("openai");

    expect(ctx.settings.openAiApiKey).toBe("");
    expect(connectedProvidersFor(ctx).map((row) => row.provider)).not.toContain("openai");
  });

  it("leaves no live provider when the last model goes", async () => {
    const { ctx, deps } = setup({
      enabledModels: [{ provider: "ollama", model: "llama3.2" }],
      providerOrder: ["ollama"]
    });

    expect(await deps.removeProvider!("ollama")).toEqual({ switchedTo: null });
    expect(ctx.settings).toMatchObject({ provider: "", defaultModel: "" });
  });
});
