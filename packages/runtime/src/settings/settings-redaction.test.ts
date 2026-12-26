import { describe, expect, it } from "vitest";

import { type AppSettings } from "./app-settings.js";
import { defaultSettings } from "./default-settings.js";
import {
  customSlotCredentialKey,
  isCredentialStoreKey,
  providerCredentialKey,
  redactSessionRecordForPersistence,
  redactSettingsForPersistence
} from "./settings-redaction.js";

describe("provider credential keys", () => {
  it("maps static providers to their settings secret field", () => {
    expect(providerCredentialKey("openai")).toBe("openAiApiKey");
    expect(providerCredentialKey("anthropic")).toBe("anthropicApiKey");
    expect(providerCredentialKey("custom")).toBe("customProviderApiKey");
    expect(providerCredentialKey("lmstudio")).toBe("providerApiKey:lmstudio");
  });

  it("maps extra custom slots to the browser-safe flat key", () => {
    expect(providerCredentialKey("custom:eden")).toBe("customProvider:eden:apiKey");
    expect(customSlotCredentialKey("default")).toBe("customProviderApiKey");
    expect(customSlotCredentialKey("eden")).toBe("customProvider:eden:apiKey");
  });
});

describe("settings redaction", () => {
  it("drops the credential-store keys the native layers flatten into settings", () => {
    const live = {
      ...defaultSettings,
      "customProviderApiKey:slot-a": "sk-invented-slot",
      "providerApiKey:openai": "sk-invented-keyed",
      "customProvider:slot-b:apiKey": "sk-invented-flat"
    } as unknown as AppSettings;
    const safe = redactSettingsForPersistence(live) as unknown as Record<string, unknown>;
    expect(Object.keys(safe).filter(isCredentialStoreKey)).toEqual([]);
    expect(JSON.stringify(safe)).not.toContain("sk-invented");
    const record = redactSessionRecordForPersistence({ settings: live });
    expect(JSON.stringify(record)).not.toContain("sk-invented");
    expect(isCredentialStoreKey("customProviderApiKey")).toBe(false);
    expect(isCredentialStoreKey("customProviders")).toBe(false);
  });

  it("clears secrets without mutating the live settings object", () => {
    const live = { ...defaultSettings, providerApiKey: "secret", exaApiKey: "exa-secret" };
    const safe = redactSettingsForPersistence(live);
    expect(safe.providerApiKey).toBe("");
    expect(safe.exaApiKey).toBe("");
    expect(live.providerApiKey).toBe("secret");
  });

  it("strips custom slot api keys without mutating live settings", () => {
    const live = {
      ...defaultSettings,
      customProviders: [
        { id: "eden", name: "Eden", baseUrl: "https://api.edenai.co/v2/llm", apiKey: "secret-slot" }
      ]
    };
    const safe = redactSettingsForPersistence(live);
    expect(safe.customProviders?.[0]?.apiKey).toBeUndefined();
    expect(live.customProviders?.[0]?.apiKey).toBe("secret-slot");
  });

  it("sanitizes settings nested in a synced session record", () => {
    const safe = redactSessionRecordForPersistence({
      id: "session",
      settings: { openRouterApiKey: "secret", themeId: "dark" }
    });
    expect(safe.settings).toMatchObject({
      openRouterApiKey: "",
      providerApiKey: "",
      deepSeekApiKey: "",
      themeId: "dark"
    });
  });

  it("blanks per-provider keys in a synced session record, keeping the ids", () => {
    const safe = redactSessionRecordForPersistence({
      id: "session",
      settings: { providerApiKeys: { mistral: "fake-key-one", cohere: "fake-key-two" } }
    });
    expect(safe.settings).toMatchObject({ providerApiKeys: { mistral: "", cohere: "" } });
  });
});

describe("redactSettingsForPersistence on a settings record", () => {
  it("blanks keys and slot secrets of a partial record and keeps its type", () => {
    const slice: Record<string, unknown> = {
      themeId: "dark",
      openAiApiKey: "sk-invented",
      customProviders: [{ id: "slot", name: "Slot", baseUrl: "http://localhost:1", apiKey: "k" }]
    };
    const safe = redactSettingsForPersistence(slice);
    expect(safe.openAiApiKey).toBe("");
    expect(safe.themeId).toBe("dark");
    expect(safe.customProviders).toEqual([
      { id: "slot", name: "Slot", baseUrl: "http://localhost:1" }
    ]);
    expect(slice.openAiApiKey).toBe("sk-invented");
  });
});
