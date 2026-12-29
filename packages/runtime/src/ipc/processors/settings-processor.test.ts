import { describe, expect, it, vi } from "vitest";
import { AgentStore } from "../../agent/store/agent-store.js";
import { withSessionThinkingState } from "../../agent/store/agent-store-session-reducers.js";
import type { AppSettings } from "../../settings/app-settings.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { handleSettingsAction } from "./settings-processor.js";
import type { ChatToolSettingsCatalog } from "../../tools/chat-tool-settings-catalog.js";
import { hostKeyHandoff } from "../../provider/host-key-handoff.js";

/** `changeSettings` as the host serves it: the change applied to what `getSettings` holds. */
function changingThrough(deps: IpcServerDeps): IpcServerDeps {
  return {
    ...deps,
    changeSettings: async (change) => void (await deps.updateSettings!(change(deps.getSettings!())))
  };
}

describe("setChatThinkingMode", () => {
  it("drops the chat's own level even when the pick equals the app setting", async () => {
    const store = new AgentStore({ sessionId: "s" });
    store.setState((prev) => withSessionThinkingState(prev, "high"));
    const updateSettings = vi.fn(async () => {});
    const deps = changingThrough({
      store,
      getSettings: () => ({ chatThinkingMode: "off" }) as AppSettings,
      updateSettings
    } as unknown as IpcServerDeps);

    const broadcastState = vi.fn();
    const outcome = await handleSettingsAction({ deps, broadcastState }, "setChatThinkingMode", {
      mode: "off"
    });

    expect(outcome).toEqual({ handled: true, result: { success: true } });
    expect(store.getState().chatThinkingMode).toBeUndefined();
    expect(updateSettings).toHaveBeenCalledWith(
      expect.objectContaining({ chatThinkingMode: "off" })
    );
  });

  it("ships a frame after the pick, since a chat without its own level moves no store", async () => {
    const store = new AgentStore({ sessionId: "s" });
    const order: string[] = [];
    const deps = changingThrough({
      store,
      getSettings: () => ({ chatThinkingMode: "auto" }) as AppSettings,
      updateSettings: vi.fn(async () => {
        order.push("save");
      })
    } as unknown as IpcServerDeps);
    const broadcastState = vi.fn(() => order.push("broadcast"));

    await handleSettingsAction({ deps, broadcastState }, "setChatThinkingMode", { mode: "high" });
    await handleSettingsAction({ deps, broadcastState }, "setChatThinkingMode", { mode: "" });

    expect(order).toEqual(["save", "broadcast"]);
  });

  it("remembers the pick for the model the chat runs on", async () => {
    const store = new AgentStore({ sessionId: "s" });
    store.setState((prev) => ({
      ...prev,
      activeModel: "harbour-7b",
      activeProvider: "custom:lan"
    }));
    const updateSettings = vi.fn(async () => {});
    const deps = changingThrough({
      store,
      getSettings: () =>
        ({
          chatThinkingMode: "high",
          chatThinkingModeByModel: { "opencodego|deepseek-flash": "low" }
        }) as unknown as AppSettings,
      updateSettings
    } as unknown as IpcServerDeps);

    await handleSettingsAction({ deps, broadcastState: vi.fn() }, "setChatThinkingMode", {
      mode: "off"
    });

    expect(updateSettings).toHaveBeenCalledWith({
      chatThinkingMode: "off",
      chatThinkingModeByModel: {
        "opencodego|deepseek-flash": "low",
        "custom:lan|harbour-7b": "off"
      }
    });
  });
});

describe("the thinking level of designs", () => {
  function designHost(stored: Partial<AppSettings>, isDesignChat: boolean) {
    const store = new AgentStore({ sessionId: "s" });
    store.setState((prev) => ({
      ...withSessionThinkingState(prev, "max"),
      activeModel: "deepseek-flash",
      activeProvider: "opencodego"
    }));
    const held = { settings: stored as AppSettings };
    const deps = changingThrough({
      store,
      isDesignChat: () => isDesignChat,
      getSettings: () => held.settings,
      updateSettings: async (next: AppSettings) => {
        held.settings = next;
      }
    } as unknown as IpcServerDeps);
    const call = (method: string, params: unknown) =>
      handleSettingsAction({ deps, broadcastState: vi.fn() }, method, params);
    return { store, held, call };
  }

  it("keeps a pick made in a design away from the app's level", async () => {
    const { held, store, call } = designHost({ chatThinkingMode: "high" }, true);

    await call("setChatThinkingMode", { mode: "medium" });

    expect(held.settings).toEqual({
      chatThinkingMode: "high",
      designThinkingModeByModel: { "opencodego|deepseek-flash": "medium" }
    });
    expect(store.getState().chatThinkingMode).toBeUndefined();
  });

  it("takes the start page's pick for designs to come without touching the open chat", async () => {
    const { held, store, call } = designHost({ chatThinkingMode: "high" }, false);
    const target = { modelId: "deepseek-flash", provider: "opencodego" };
    expect(await call("getThinkingVariants", target)).toMatchObject({
      result: { designLevelId: "low" }
    });

    await call("setChatThinkingMode", {
      mode: "high",
      designModel: "deepseek-flash",
      provider: "opencodego"
    });

    expect(held.settings.chatThinkingModeByModel).toBeUndefined();
    expect(store.getState().chatThinkingMode).toBe("max");
    expect(await call("getThinkingVariants", target)).toMatchObject({
      result: { designLevelId: "high" }
    });
  });
});

describe("setModel", () => {
  it("keeps a setting saved while the pick was still being applied", async () => {
    let stored = { provider: "lmstudio", maxTurns: 3 } as AppSettings;
    const deps = changingThrough({
      store: new AgentStore({ sessionId: "s" }),
      selectionStore: {
        setDefaultModel: async () => {
          stored = { ...stored, maxTurns: 9 };
        }
      },
      getSettings: () => stored,
      updateSettings: async (next: AppSettings) => {
        stored = next;
      }
    } as unknown as IpcServerDeps);

    await handleSettingsAction({ deps, broadcastState: vi.fn() }, "setModel", { model: "qwen" });

    expect(stored).toMatchObject({ maxTurns: 9, defaultModel: "qwen" });
  });
});

describe("provider key hand-over", () => {
  it("is released by a whole-settings write, never by a narrower setting route", async () => {
    const received = vi.spyOn(hostKeyHandoff, "received");
    const deps = changingThrough({
      store: new AgentStore({ sessionId: "s" }),
      getSettings: () => ({ chatThinkingMode: "auto" }) as AppSettings,
      updateSettings: vi.fn(async () => {})
    } as unknown as IpcServerDeps);
    const context = { deps, broadcastState: vi.fn() };

    await handleSettingsAction(context, "setChatThinkingMode", { mode: "high" });
    expect(received).not.toHaveBeenCalled();

    await handleSettingsAction(context, "updateSettings", {
      settings: { chatThinkingMode: "auto" }
    });
    expect(received).toHaveBeenCalledTimes(1);
    received.mockRestore();
  });
});

describe("patchSettings", () => {
  const patching = () => {
    const patchSettings = vi.fn(async (_change: (current: AppSettings) => AppSettings) => {});
    const deps = { store: new AgentStore({ sessionId: "s" }), patchSettings };
    const context = { deps: deps as unknown as IpcServerDeps, broadcastState: vi.fn() };
    return { patchSettings, context };
  };

  it("answers with no settings and sends the change to every client", async () => {
    const { patchSettings, context } = patching();
    const outcome = await handleSettingsAction(context, "patchSettings", {
      patch: { openRouterApiKey: "sk-test-key" }
    });
    expect(outcome).toEqual({ handled: true, result: { success: true } });
    expect(patchSettings).toHaveBeenCalledTimes(1);
    expect(context.broadcastState).toHaveBeenCalledTimes(1);
  });

  it("counts as the host's key handoff only when the patch says so", async () => {
    const received = vi.spyOn(hostKeyHandoff, "received");
    const { context } = patching();
    await handleSettingsAction(context, "patchSettings", {
      patch: { openRouterApiKey: "sk-test-key" }
    });
    expect(received).not.toHaveBeenCalled();
    await handleSettingsAction(context, "patchSettings", { patch: {}, hostKeys: true });
    expect(received).toHaveBeenCalledTimes(1);
    received.mockRestore();
  });

  it("refuses an unknown key as a bad request before anything is queued", async () => {
    const { patchSettings, context } = patching();
    await expect(
      handleSettingsAction(context, "patchSettings", { patch: { tokenCounts: true } })
    ).rejects.toMatchObject({ status: 400 });
    expect(patchSettings).not.toHaveBeenCalled();
    expect(context.broadcastState).not.toHaveBeenCalled();
  });
});

describe("listChatToolCatalog", () => {
  const catalog = async (settings: Partial<AppSettings>) => {
    const deps = { getSettings: () => settings as AppSettings } as unknown as IpcServerDeps;
    const outcome = await handleSettingsAction(
      { deps, broadcastState: vi.fn() },
      "listChatToolCatalog",
      undefined
    );
    const result = (outcome as { result: ChatToolSettingsCatalog }).result;
    return new Map(
      result.groups.flatMap((group) => group.tools.map((tool) => [tool.name, tool] as const))
    );
  };

  it("reports each tool's default and its state under the user's two lists", async () => {
    const fresh = await catalog({});
    expect(fresh.get("create_document")).toMatchObject({ defaultDeferred: true, active: false });
    expect(fresh.get("web_fetch")).toMatchObject({ defaultDeferred: false, active: true });
    const changed = await catalog({
      chatDisabledTools: ["web_fetch"],
      chatEnabledTools: ["create_document"]
    });
    expect(changed.get("create_document")).toMatchObject({ defaultDeferred: true, active: true });
    expect(changed.get("web_fetch")).toMatchObject({ defaultDeferred: false, active: false });
  });
});
