import { readFile } from "node:fs/promises";
import path from "node:path";

import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { createMemorySecretStore } from "../utils/os-secret-store.js";
import { isSecretBackupPath } from "../backup/backup-include.js";
import type { AppSettings } from "./app-settings.js";
import { defaultSettings } from "./default-settings.js";
import {
  createProviderKeyVault,
  PROVIDER_KEYS_FILE,
  providerKeyChanges,
  withStoredProviderKeys
} from "./provider-key-vault.js";
import { removeProviderFromSettings } from "./remove-provider.js";
import { redactSettingsForPersistence } from "./settings-redaction.js";

const settings = (over: Partial<AppSettings>): AppSettings => ({ ...defaultSettings, ...over });

const full = settings({
  openAiApiKey: "key-openai",
  providerApiKeys: { opencodego: "key-go" },
  customProviders: [
    { id: "default", name: "Own", baseUrl: "http://one.test/v1", apiKey: "key-own" },
    { id: "lab", name: "Lab", baseUrl: "http://two.test/v1", apiKey: "key-lab" }
  ]
});

describe("provider key vault", () => {
  it("gives a runtime that reads the redacted settings every key back", async () => {
    const configDir = await makeTempDir("mokun-provider-keys-");
    const vault = createProviderKeyVault({ configDir, store: createMemorySecretStore() });
    await vault.putMany(providerKeyChanges(settings({}), full).put);

    const onDisk = await readFile(path.join(configDir, PROVIDER_KEYS_FILE), "utf8");
    expect(onDisk).not.toContain("key-");
    const filled = withStoredProviderKeys(redactSettingsForPersistence(full), await vault.all());
    expect(filled).toMatchObject({
      openAiApiKey: "key-openai",
      providerApiKeys: { opencodego: "key-go" },
      customProviders: [{ apiKey: "key-own" }, { apiKey: "key-lab" }]
    });
    expect(isSecretBackupPath(PROVIDER_KEYS_FILE)).toBe(true);
  });

  it("takes only keys the settings list, and keeps the ones they hold", () => {
    const mine = settings({ openAiApiKey: "newer", providerApiKeys: {} });
    const keys = { openAiApiKey: "older", "providerApiKey:opencodego": "key-go" };
    expect(withStoredProviderKeys(mine, keys)).toBe(mine);
  });
});

describe("what a settings write means for the vault", () => {
  it("does not read a blank as a removal when this runtime never had the key", () => {
    const blank = redactSettingsForPersistence(full);
    expect(providerKeyChanges(blank, { ...blank, maxTurns: 5 })).toEqual({ put: {}, remove: [] });
  });

  it("removes a cleared key and the key of a removed provider", () => {
    expect(providerKeyChanges(full, { ...full, openAiApiKey: "" }).remove).toEqual([
      "openAiApiKey"
    ]);
    const blank = redactSettingsForPersistence(full);
    expect(
      providerKeyChanges(blank, removeProviderFromSettings(blank, "opencodego")).remove
    ).toEqual(["providerApiKey:opencodego"]);
    expect(
      providerKeyChanges(blank, removeProviderFromSettings(blank, "custom:lab")).remove
    ).toEqual(["customProvider:lab:apiKey"]);
  });
});
