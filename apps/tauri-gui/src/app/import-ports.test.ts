import { beforeEach, describe, expect, it, vi } from "vitest";

const pickerBridge = vi.fn();
const forgetBridge = vi.fn();
vi.mock("../infrastructure/tauri/import-bridge.js", () => ({
  previewImportFromPicker: (...args: unknown[]) => pickerBridge(...args),
  forgetImportPaths: () => forgetBridge()
}));
vi.mock("../infrastructure/tauri/desktop-bridge.js", () => ({
  desktopBridgeAvailable: () => true
}));

import type { ChatStore } from "../application/chat-store.js";
import type { ProviderActions } from "../features/providers/provider-actions.js";
import { createImportDeps, createImportManageDeps } from "./import-ports.js";

function fakeStore(answer: (method: string, params: unknown) => unknown): {
  store: ChatStore;
  calls: Array<{ method: string; params: unknown }>;
} {
  const calls: Array<{ method: string; params: unknown }> = [];
  const store = {
    executeRaw: vi.fn(async (method: string, params: unknown) => {
      calls.push({ method, params });
      return { kind: "ok", id: "1", result: answer(method, params) };
    }),
    getSnapshot: () => ({ stream: { connectionId: "conn-1" } })
  } as unknown as ChatStore;
  return { store, calls };
}

const providers = {
  list: async () => [{ id: "lmstudio", name: "LM Studio", isLocal: true }]
} as unknown as ProviderActions;

const previewResult = {
  success: true,
  previewId: "p1",
  app: "claude",
  sorted: true,
  memories: [],
  projects: [],
  looseConversations: { count: 0 },
  skipped: 0,
  leftOut: { images: 0, files: 0, chats: 0 }
};

beforeEach(() => {
  pickerBridge.mockReset();
  forgetBridge.mockReset();
});

describe("import ports", () => {
  it("sends pasted text over the generic transport without any path", async () => {
    const { store, calls } = fakeStore(() => previewResult);
    const deps = createImportDeps({ chatStore: store, providers, openUrl: vi.fn() });
    const outcome = await deps.previewPaste("- a line", "claude");
    expect(outcome.kind).toBe("ok");
    expect(calls).toEqual([
      {
        method: "previewImport",
        params: { paste: { text: "- a line", app: "claude" }, sort: true }
      }
    ]);
    expect(JSON.stringify(calls)).not.toContain("paths");
  });

  it("previews picked files only through the native picker command", async () => {
    const { store, calls } = fakeStore(() => previewResult);
    pickerBridge.mockResolvedValue(previewResult);
    const deps = createImportDeps({ chatStore: store, providers, openUrl: vi.fn() });
    const outcome = await deps.pick?.("files", true);
    expect(outcome?.kind).toBe("ok");
    expect(pickerBridge).toHaveBeenCalledWith("conn-1", "files", true);
    expect(calls).toEqual([]);
  });

  it("reads a closed picker as cancelled", async () => {
    const { store } = fakeStore(() => previewResult);
    pickerBridge.mockResolvedValue({ success: false, cancelled: true });
    const deps = createImportDeps({ chatStore: store, providers, openUrl: vi.fn() });
    expect(await deps.pick?.("folder", false)).toEqual({ kind: "cancelled" });
  });

  it("words the learning question from the settings and the provider list", async () => {
    const { store } = fakeStore((method) =>
      method === "getSettings"
        ? {
            provider: "lmstudio",
            defaultModel: "/models/qwen-7b.gguf",
            chatSpaceMemoryEnabled: true
          }
        : null
    );
    const deps = createImportDeps({ chatStore: store, providers, openUrl: vi.fn() });
    expect(await deps.context()).toEqual({
      model: {
        provider: "lmstudio",
        providerName: "LM Studio",
        model: "qwen-7b.gguf",
        local: true
      },
      chatSpaceMemory: true
    });
    expect((await deps.context({ provider: "other", model: "m1" })).model).toMatchObject({
      provider: "other",
      model: "m1",
      local: false
    });
  });

  it("lists and undoes past imports", async () => {
    const { store, calls } = fakeStore((method) =>
      method === "getImportStatus"
        ? {
            batches: [
              { batchId: "b1", app: "chatgpt", createdAt: "2026-12-01T10:00:00Z", counts: {} }
            ]
          }
        : { success: true, removed: { memories: 2, chats: 3, projects: 1 } }
    );
    const manage = createImportManageDeps(store);
    expect((await manage.status()).batches).toHaveLength(1);
    expect((await manage.undo("b1")).removed).toEqual({ memories: 2, chats: 3, projects: 1 });
    expect(calls.map((call) => call.method)).toEqual(["getImportStatus", "undoImport"]);
  });
});
