import { describe, expect, it } from "vitest";
import { defaultSettings } from "../settings/default-settings.js";
import {
  adoptPeerMainModelPick,
  defaultMainModelPick,
  defaultProviderId,
  hasSelectedProvider,
  resolvePickProvider,
  resolveSessionMainModelPick
} from "./role-provider-policy.js";

describe("role-provider-policy", () => {
  it("implies no provider until one is chosen", () => {
    expect(defaultSettings.provider).toBe("");
    expect(hasSelectedProvider(defaultSettings)).toBe(false);
    const { provider: _unset, ...withoutProvider } = defaultSettings;
    expect(defaultProviderId(withoutProvider)).toBe("");
    expect(defaultMainModelPick(defaultSettings)).toEqual({ provider: "", model: "" });
    expect(hasSelectedProvider({ provider: " ollama " })).toBe(true);
    expect(defaultProviderId({ ...defaultSettings, provider: " ollama " })).toBe("ollama");
  });

  it("runs the session pick's provider, else the settings provider", () => {
    const settings = { ...defaultSettings, provider: "lmstudio" };
    expect(resolvePickProvider(settings, { provider: "anthropic" })).toBe("anthropic");
    expect(resolvePickProvider(settings, { provider: " " })).toBe("lmstudio");
    expect(resolvePickProvider(settings, null)).toBe("lmstudio");
    expect(resolvePickProvider(settings)).toBe("lmstudio");
  });

  it("a peer's file replaces our pick only when it carries a complete one", () => {
    const current = { provider: "anthropic", model: "claude" };
    expect(adoptPeerMainModelPick(current, { activeModel: "qwen" })).toBe(current);
    expect(adoptPeerMainModelPick(current, null)).toBe(current);
    expect(
      adoptPeerMainModelPick(current, { activeProvider: "lmstudio", activeModel: "qwen" })
    ).toEqual({
      provider: "lmstudio",
      model: "qwen"
    });
  });

  it("restores only a complete persisted pick", () => {
    const settings = { ...defaultSettings, provider: "lmstudio", defaultModel: "qwen" };
    expect(
      resolveSessionMainModelPick({ activeProvider: "anthropic", activeModel: "claude" }, settings)
    ).toEqual({ provider: "anthropic", model: "claude" });
    // Legacy file: a bare model id names nothing on today's default provider.
    expect(resolveSessionMainModelPick({ activeModel: "old-model" }, settings)).toEqual({
      provider: "lmstudio",
      model: "qwen"
    });
    expect(resolveSessionMainModelPick(null, settings)).toEqual(defaultMainModelPick(settings));
    expect(defaultMainModelPick({ ...settings, defaultModel: "" }, "fallback").model).toBe(
      "fallback"
    );
  });
});
