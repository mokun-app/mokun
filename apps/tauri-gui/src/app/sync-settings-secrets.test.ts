import { describe, expect, it, vi } from "vitest";

import type { ChatStore } from "../application/chat-store.js";
import type { CommandOutcome } from "../application/command-outcome.js";
import { syncSettingsToRuntime } from "./sync-settings-secrets.js";

const record = {
  themeId: "dark",
  openAiApiKey: "held",
  providerApiKeys: { opencodego: "held" },
  customProviders: [{ id: "alt", name: "Alt", baseUrl: "http://localhost:1", apiKey: "" }]
};

function store(answer: (method: string) => CommandOutcome) {
  const command = vi.fn(async (method: string, _params?: unknown) => answer(method));
  const executeRaw = vi.fn(async () => ({ kind: "ok" as const, id: "1", result: record }));
  return { chatStore: { command, executeRaw } as unknown as ChatStore, command };
}

const done = (): CommandOutcome => ({ kind: "done", result: { success: true } });

function sent(command: ReturnType<typeof store>["command"], call = 0) {
  const [method, params] = command.mock.calls[call]!;
  expect(method).toBe("patchSettings");
  return (params as { patch: Record<string, unknown> }).patch;
}

describe("syncSettingsToRuntime", () => {
  it("never sends a key the runtime holds after an edit that changed no key", async () => {
    const { chatStore, command } = store(done);
    await syncSettingsToRuntime(chatStore);
    const patch = sent(command);
    expect(patch).not.toHaveProperty("themeId");
    expect(patch).not.toHaveProperty("openAiApiKey");
    expect(patch).not.toHaveProperty("providerApiKeys");
    expect(patch).not.toHaveProperty("customProviderApiKey");
    // What it lacks is offered; the shell fills only what the keyring holds.
    expect(patch.anthropicApiKey).toBe("");
    expect(patch.customProviders).toEqual({ alt: { apiKey: "" } });
  });

  it("sends the key this app just stored over the runtime's", async () => {
    const { chatStore, command } = store(done);
    await syncSettingsToRuntime(chatStore, {
      changed: ["openAiApiKey", "providerApiKey:opencodego", "customProviderApiKey"]
    });
    const patch = sent(command);
    expect(patch.openAiApiKey).toBe("");
    expect(patch.providerApiKeys).toEqual({ opencodego: "" });
    expect(patch.customProviders).toEqual({ alt: { apiKey: "" }, default: { apiKey: "" } });
  });

  it("removes a cleared key with null before handing the rest over", async () => {
    const { chatStore, command } = store(done);
    await syncSettingsToRuntime(chatStore, {
      removed: [
        "openAiApiKey",
        "providerApiKey:opencodego",
        "customProvider:alt:apiKey",
        // No default slot in the record: nothing to remove, and none is made.
        "customProviderApiKey"
      ]
    });
    expect(sent(command)).toEqual({
      openAiApiKey: null,
      providerApiKeys: { opencodego: null },
      customProviders: { alt: { apiKey: null } }
    });
    expect(command).toHaveBeenCalledTimes(2);
  });

  it("writes the whole record, changed keys blank, for a runtime without the method", async () => {
    const { chatStore, command } = store((method) =>
      method === "patchSettings"
        ? { kind: "refused", reason: "Unknown action: patchSettings", unknown: false }
        : done()
    );
    await syncSettingsToRuntime(chatStore, {
      changed: ["openAiApiKey"],
      removed: ["providerApiKey:opencodego"]
    });
    expect(command).toHaveBeenLastCalledWith("updateSettings", {
      settings: { ...record, openAiApiKey: "", providerApiKeys: { opencodego: "" } }
    });
  });
});
