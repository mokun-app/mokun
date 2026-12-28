import { makeTempDir } from "@mokun/core/test-support";
import { createProviderKeyVault } from "@mokun/runtime";
import { describe, expect, it, vi } from "vitest";

import { wireProviderKeys } from "./provider-keys-wiring.js";
import { createSettingsUpdater } from "./settings-apply.js";
import { createSessionHostFixture, GatedGateway } from "./test-support/session-host-fixture.js";

type SecretStore = Extract<Parameters<typeof createProviderKeyVault>[0]["store"], { kind: string }>;

function createMemorySecretStore(): SecretStore {
  const values = new Map<string, string>();
  return {
    kind: "memory",
    get: (account) => Promise.resolve(values.get(account)),
    set: (account, value) => Promise.resolve(void values.set(account, value)),
    add: (account, value) => {
      const free = !values.has(account);
      if (free) values.set(account, value);
      return Promise.resolve(free);
    }
  };
}

async function runtime(configDir: string, store = createMemorySecretStore()) {
  const { ctx } = createSessionHostFixture(new GatedGateway(() => ({ content: "ok" })));
  ctx.configDir = configDir;
  ctx.persistProjectSettingsOrThrow = vi.fn();
  ctx.webSearchOptionsFromSettings = () => ({}) as never;
  ctx.docsyncController = { toggleEnabled: () => {} } as never;
  ctx.projectKnowledgeIndex = undefined;
  ctx.projectKnowledgeFreshness = undefined;
  ctx.settings = { ...ctx.settings, provider: "openai", openAiApiKey: "" };
  const host = new Proxy(ctx, {
    get: (target, key, receiver) =>
      key in target ? Reflect.get(target, key, receiver) : () => undefined
  });
  const vault = createProviderKeyVault({ configDir, store });
  await wireProviderKeys(host, vault);
  return { ctx: host, vault, updater: createSettingsUpdater(host) };
}

describe("provider keys across the runtimes of one user", () => {
  it("a key set in one runtime is there when the next one starts", async () => {
    const configDir = await makeTempDir("mokun-keys-");
    const store = createMemorySecretStore();
    const first = await runtime(configDir, store);
    await first.updater.changeSettings((now) => ({ ...now, openAiApiKey: "key-one" }));
    await vi.waitFor(async () => expect(await first.vault.all()).toHaveProperty("openAiApiKey"));

    const second = await runtime(configDir, store);
    expect(second.ctx.settings.openAiApiKey).toBe("key-one");
  });

  it("a runtime that started before the key was stored takes it before a run", async () => {
    const configDir = await makeTempDir("mokun-keys-");
    const early = await runtime(configDir);
    await early.vault.putMany({ openAiApiKey: "key-late" });

    await early.ctx.ensureProviderKey!("");
    expect(early.ctx.settings.openAiApiKey).toBe("key-late");
  });

  it("clearing the key removes the stored one", async () => {
    const configDir = await makeTempDir("mokun-keys-");
    const { updater, vault } = await runtime(configDir);
    await updater.changeSettings((now) => ({ ...now, openAiApiKey: "key-one" }));
    await updater.changeSettings((now) => ({ ...now, openAiApiKey: "" }));
    await vi.waitFor(async () => expect(await vault.all()).toEqual({}));
  });
});
