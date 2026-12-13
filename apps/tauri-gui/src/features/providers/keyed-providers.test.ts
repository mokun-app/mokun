import { describe, expect, it } from "vitest";

import { readProviderEntry, secretLabelFor, urlFieldsFor } from "./provider-catalog.js";
import {
  applyProviderDrafts,
  readSettingString,
  type FieldState
} from "./provider-settings-model.js";

const zai = readProviderEntry({
  id: "zai",
  name: "Z.AI",
  description: "GLM models",
  isLocal: false,
  requiresApiKey: true,
  defaultBaseUrl: "https://api.z.ai/api/paas/v4",
  isActive: false,
  keyedCredentials: true,
  baseUrlChoices: [
    { label: "International", baseUrl: "https://api.z.ai/api/paas/v4" },
    { label: "broken" }
  ]
})!;

const clean: FieldState = { draft: "", dirty: false, keyDraft: "", keyBusy: false, error: null };

const llamacpp = readProviderEntry({
  id: "llamacpp",
  name: "llama.cpp",
  description: "Run models locally with llama-server",
  isLocal: true,
  requiresApiKey: false,
  defaultBaseUrl: "http://127.0.0.1:8080/v1",
  isActive: false,
  keyedCredentials: true
})!;
const lmstudio = readProviderEntry({
  id: "lmstudio",
  name: "LM Studio",
  description: "Local server",
  isLocal: true,
  requiresApiKey: false,
  defaultBaseUrl: "http://localhost:1234/v1",
  isActive: false
})!;

describe("local providers", () => {
  it("offer an optional key and a plain base URL, llama.cpp through the per-provider maps", () => {
    expect(secretLabelFor("llamacpp", llamacpp)).toBe("API key (optional)");
    expect(secretLabelFor("lmstudio", lmstudio)).toBe("API key (optional)");
    expect(secretLabelFor("ollama")).toBe("API key (optional)");
    expect(urlFieldsFor("llamacpp", llamacpp)).toEqual([
      {
        label: "Base URL",
        key: "map:providerBaseUrls:llamacpp",
        placeholder: "http://127.0.0.1:8080/v1"
      }
    ]);
  });

  it("list the id for key injection, LM Studio and Ollama without a keyed catalog entry", () => {
    const { next } = applyProviderDrafts({}, "lmstudio", () => clean, lmstudio);
    expect(next.providerApiKeys).toEqual({ lmstudio: "" });
  });
});

describe("catalog providers in the Tauri providers pane", () => {
  it("reads the catalog flag and the valid base URL choices from the runtime list", () => {
    expect(zai.keyedCredentials).toBe(true);
    expect(zai.baseUrlChoices).toEqual([
      { label: "International", baseUrl: "https://api.z.ai/api/paas/v4" }
    ]);
    expect(secretLabelFor("zai", zai)).toBe("API key");
    expect(urlFieldsFor("zai", zai)).toEqual([
      {
        label: "Base URL (optional)",
        key: "map:providerBaseUrls:zai",
        placeholder: "https://api.z.ai/api/paas/v4"
      }
    ]);
  });

  it("writes the base URL into the per-provider map and lists the id for key injection", () => {
    const settings = { providerBaseUrls: { moonshot: "https://api.moonshot.cn/v1" } };
    expect(readSettingString(settings, "map:providerBaseUrls:moonshot")).toBe(
      "https://api.moonshot.cn/v1"
    );
    const { next } = applyProviderDrafts(
      settings,
      "zai",
      (key) =>
        key === "map:providerBaseUrls:zai"
          ? { ...clean, draft: " https://open.bigmodel.cn/api/paas/v4 ", dirty: true }
          : clean,
      zai
    );
    expect(next.providerBaseUrls).toEqual({
      moonshot: "https://api.moonshot.cn/v1",
      zai: "https://open.bigmodel.cn/api/paas/v4"
    });
    expect(next.providerApiKeys).toEqual({ zai: "" });
  });
});
