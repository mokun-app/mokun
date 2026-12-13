import { describe, expect, it } from "vitest";
import { defaultSettings } from "../agent/theme.js";
import {
  adoptPeerMainModelPick,
  defaultMainModelPick,
  defaultProviderId,
  hasSelectedProvider,
  resolveProviderForRole,
  resolveSessionMainModelPick,
  resolveRoleModelOverride,
  roleOverridesFromSettings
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

  it("inherits default provider when role provider is empty", () => {
    const settings = { ...defaultSettings, provider: "lmstudio", subAgentProvider: "" };
    expect(resolveProviderForRole(settings, "subagent")).toBe("lmstudio");
  });

  it("ignores a role provider without a role model (the main model id is not valid there)", () => {
    const settings = {
      ...defaultSettings,
      provider: "lmstudio",
      subAgentProvider: "openrouter",
      subAgentModel: ""
    };
    expect(resolveProviderForRole(settings, "subagent")).toBe("lmstudio");
    expect(roleOverridesFromSettings(settings)).toEqual({ subagent: null });
  });

  it("resolves a remote sub-agent beside a local main model", () => {
    const settings = {
      ...defaultSettings,
      provider: "lmstudio",
      defaultModel: "qwen3.6-35b-a3b",
      subAgentProvider: "openrouter",
      subAgentModel: "anthropic/claude-sonnet-4"
    };
    expect(resolveProviderForRole(settings, "subagent")).toBe("openrouter");
    expect(resolveProviderForRole(settings, "main")).toBe("lmstudio");
    expect(resolveRoleModelOverride(settings, "subagent")).toBe("anthropic/claude-sonnet-4");
    expect(resolveRoleModelOverride(settings, "main")).toBe("qwen3.6-35b-a3b");
    expect(roleOverridesFromSettings(settings)).toEqual({
      subagent: "anthropic/claude-sonnet-4"
    });
  });

  it("main and inheriting roles follow the session pick; overrides still win", () => {
    const settings = {
      ...defaultSettings,
      provider: "lmstudio",
      subAgentProvider: "openrouter",
      subAgentModel: "anthropic/claude-sonnet-4"
    };
    const pick = { provider: "anthropic" };
    expect(resolveProviderForRole(settings, "main", pick)).toBe("anthropic");
    expect(resolveProviderForRole(settings, "subagent", pick)).toBe("openrouter");
    expect(resolveProviderForRole({ ...settings, subAgentModel: "" }, "subagent", pick)).toBe(
      "anthropic"
    );
    expect(resolveProviderForRole(settings, "main", null)).toBe("lmstudio");
  });

  it("a role model without its own provider runs on the settings provider, not the chat's", () => {
    const settings = {
      ...defaultSettings,
      provider: "lmstudio",
      subAgentModel: "qwen-coder",
      subAgentProvider: ""
    };
    expect(resolveProviderForRole(settings, "subagent", { provider: "anthropic" })).toBe(
      "lmstudio"
    );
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
