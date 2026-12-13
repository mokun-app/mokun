import { describe, expect, it } from "vitest";
import { defaultSettings } from "../agent/theme.js";
import { buildResetSettings } from "./settings-reset.js";

describe("buildResetSettings", () => {
  it("restores defaults but keeps API keys and provider URLs", () => {
    const current = {
      ...defaultSettings,
      maxContextMessages: 120,
      cavemanLevel: "full" as const,
      subAgentModel: "cloud-sub-agent",
      subAgentProvider: "openrouter",
      openRouterApiKey: "sk-test",
      lmStudioBaseUrl: "http://127.0.0.1:1234/v1",
      provider: "lmstudio",
      activeSessionId: "sess-1"
    };
    const reset = buildResetSettings(current);
    expect(reset.maxContextMessages).toBe(defaultSettings.maxContextMessages);
    expect(reset.cavemanLevel).toBe("off");
    expect(reset.subAgentModel).toBe("");
    expect(reset.subAgentProvider).toBe("");
    expect(reset.openRouterApiKey).toBe("sk-test");
    expect(reset.lmStudioBaseUrl).toBe("http://127.0.0.1:1234/v1");
    expect(reset.provider).toBe("lmstudio");
    expect(reset.activeSessionId).toBe("sess-1");
    expect(reset.themeId).toBe("system");
  });
});
