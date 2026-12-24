import { describe, expect, it, vi } from "vitest";
import { AgentStore } from "../agent/store/agent-store.js";
import { enqueuePermissionAsk } from "../agent/permission/permission-ask-queue.js";
import {
  acquireActionDeps,
  createIpcActionProcessors,
  createIpcActionRouter,
  resolveActionDeps
} from "./action-router.js";
import type { IpcActionResult } from "./protocol.js";
import type { IpcServerDeps } from "./ipc-server-deps.js";
import type { AppSettings } from "../settings/app-settings.js";

describe("IPC action router", () => {
  it("routes a backup request while retaining companion authorization", async () => {
    const context = {
      deps: {} as unknown as IpcServerDeps,
      broadcastState: vi.fn(),
      broadcastSessionListUpdated: vi.fn(),
      resolveMemoryWorkspaceHash: () => "workspace"
    };
    const processors = createIpcActionProcessors(context);
    await expect(
      createIpcActionRouter(context, processors).execute("exportMokunBackup", {
        destinationPath: "/tmp/mokun-backup.zip"
      })
    ).resolves.toEqual({ success: false, error: "Data folder not available" });
    await expect(
      createIpcActionRouter({ ...context, clientAuthTier: "companion" }, processors).execute(
        "installSkill",
        { path: "/tmp/skill", scope: "project" }
      )
    ).rejects.toThrow(/not allowed for companion/);
  });
  it("answers absent or mistyped params as 400 before any processor runs", async () => {
    const handle = vi.fn(async (): Promise<IpcActionResult> => ({
      handled: true,
      result: { success: true }
    }));
    const router = createIpcActionRouter({} as any, [{ name: "p", handle }]);
    const cases: Array<[string, unknown]> = [
      ["deleteSession", undefined],
      ["switchSession", {}],
      ["updateSettings", { replaceAllowedCommands: true }],
      ["readWorkspaceFile", null],
      ["workspaceFileOperation", { op: "delete" }],
      ["setSessionArchived", { id: "s", archived: "yes" }]
    ];
    for (const [method, params] of cases) {
      await expect(router.execute(method, params)).rejects.toMatchObject({
        name: "IpcRequestError",
        status: 400
      });
    }
    expect(handle).not.toHaveBeenCalled();
    await expect(router.execute("deleteSession", { id: "s" })).resolves.toEqual({ success: true });
    await router.execute("getModels", undefined);
    expect(handle).toHaveBeenLastCalledWith("getModels", {}, undefined);
  });

  it("returns the first handled processor result", async () => {
    const first = vi.fn(async (): Promise<IpcActionResult> => ({ handled: false }));
    const second = vi.fn(async (): Promise<IpcActionResult> => ({
      handled: true,
      result: { ok: true }
    }));
    const third = vi.fn(async (): Promise<IpcActionResult> => ({
      handled: true,
      result: { ok: false }
    }));

    const router = createIpcActionRouter({} as any, [
      { name: "first", handle: first },
      { name: "second", handle: second },
      { name: "third", handle: third }
    ]);

    await expect(router.execute("doThing", { value: 1 })).resolves.toEqual({ ok: true });
    expect(first).toHaveBeenCalledWith("doThing", { value: 1 }, undefined);
    expect(second).toHaveBeenCalledWith("doThing", { value: 1 }, undefined);
    expect(third).not.toHaveBeenCalled();
  });

  it("throws when no processor handles the method", async () => {
    const router = createIpcActionRouter({} as any, [
      { name: "empty", handle: vi.fn(async (): Promise<IpcActionResult> => ({ handled: false })) }
    ]);

    await expect(router.execute("missingAction", {})).rejects.toThrow(
      "Unknown action: missingAction"
    );
  });

  it("registers every IPC action processor domain", () => {
    const processors = createIpcActionProcessors({
      deps: {} as any,
      broadcastState: vi.fn(),
      broadcastSessionListUpdated: vi.fn(),
      resolveMemoryWorkspaceHash: vi.fn()
    });

    expect(processors.map((processor) => processor.name)).toEqual([
      "session",
      "design-project",
      "skill",
      "mcp",
      "memory",
      "settings",
      "provider",
      "local-model",
      "backup",
      "lsp",
      "workspaceInspector",
      "generation",
      "workbench",
      "attachment",
      "canvas",
      "design-request",
      "design-page-history",
      "chat-files",
      "project-context-files",
      "deleted-files",
      "kept-worktrees",
      "global-search",
      "interaction",
      "speech",
      "import",
      "agents"
    ]);
  });
});

describe("conversation routing (envelope sessionId, asks by id)", () => {
  const focused = new AgentStore({ sessionId: "chat-a" });
  const background = new AgentStore({ sessionId: "chat-b" });
  // Like the host's deps: the focused conversation behind getters.
  const deps = {
    get store() {
      return focused;
    },
    get agentController() {
      return { name: "a" };
    },
    sessionDeps: (id: string) =>
      id === "chat-b" ? { store: background, agentController: { name: "b" } } : null,
    liveSessionStores: () => [focused, background]
  } as unknown as IpcServerDeps;

  it("resolves the envelope's conversation once; focused / absent ids keep the deps", () => {
    expect(resolveActionDeps(deps)).toBe(deps);
    expect(resolveActionDeps(deps, "chat-a")).toBe(deps);
    const routed = resolveActionDeps(deps, "chat-b");
    expect(routed.store).toBe(background);
    expect(routed.agentController).toEqual({ name: "b" });
    // Everything not conversation-bound still comes from the shared deps.
    expect(routed.liveSessionStores).toBe(deps.liveSessionStores);
    expect(() => resolveActionDeps(deps, "chat-gone")).toThrow(/not open/);
  });

  it("answers a background chat's permission where it was asked", async () => {
    let answer: unknown;
    enqueuePermissionAsk(background, {
      entry: {
        toolCallId: "call-b",
        toolName: "shell_exec",
        reason: "run",
        resolve: (resolution: unknown) => {
          answer = resolution;
        }
      } as never
    });
    const router = createIpcActionRouter({
      deps,
      broadcastState: vi.fn(),
      broadcastSessionListUpdated: vi.fn(),
      resolveMemoryWorkspaceHash: () => "workspace"
    });
    await expect(
      router.execute("resolvePermission", { allowed: true, toolCallId: "call-b" })
    ).resolves.toEqual({ success: true });
    expect(answer).toEqual({ allowed: true });
    expect(background.getState().pendingPermission).toBeUndefined();
  });

  it("accepts only the remember rule the runtime offered", async () => {
    const answers: unknown[] = [];
    const park = (toolCallId: string) =>
      enqueuePermissionAsk(background, {
        entry: {
          toolCallId,
          toolName: "browser",
          reason: "Click",
          rememberRule: { rule: "browser(domain:shop.example.com)", label: "shop.example.com" },
          resolve: (resolution: unknown) => answers.push(resolution)
        } as never
      });
    const router = createIpcActionRouter({
      deps,
      broadcastState: vi.fn(),
      broadcastSessionListUpdated: vi.fn(),
      resolveMemoryWorkspaceHash: () => "workspace"
    });
    park("call-r1");
    await router.execute("resolvePermission", {
      allowed: true,
      toolCallId: "call-r1",
      rememberRule: "browser(domain:shop.example.com)"
    });
    park("call-r2");
    // A client cannot name a broader rule of its own.
    await router.execute("resolvePermission", {
      allowed: true,
      toolCallId: "call-r2",
      rememberRule: "browser"
    });
    expect(answers).toEqual([
      { allowed: true, rememberRule: "browser(domain:shop.example.com)" },
      { allowed: true }
    ]);
  });
});

describe("a send to a saved chat that is not live (headless session control)", () => {
  const focused = new AgentStore({ sessionId: "chat-a" });
  const saved = new AgentStore({ sessionId: "chat-saved" });
  const released: string[] = [];
  const deps = {
    get store() {
      return focused;
    },
    sessionDeps: () => null,
    openSessionDeps: (id: string) =>
      id === "chat-saved" ? { deps: { store: saved }, release: () => released.push(id) } : null
  } as unknown as IpcServerDeps;

  it("opens it for the Design tab's page methods like the design route does", () => {
    const methods = [
      "editDesignPage",
      "requestDesignAction",
      "restoreDesignPageVersion",
      "undoDesignPage"
    ];
    for (const method of methods) {
      const opened = acquireActionDeps(deps, method, "chat-saved");
      expect(opened.deps.store).toBe(saved);
      opened.release();
    }
    expect(released).toEqual(methods.map(() => "chat-saved"));
    released.length = 0;
  });

  it("opens it for what an editor still saves after its chat was left", () => {
    for (const method of ["saveWhiteboard", "loadWhiteboard", "updateEmailDraft"]) {
      const opened = acquireActionDeps(deps, method, "chat-saved");
      expect(opened.deps.store).toBe(saved);
      opened.release();
    }
    released.length = 0;
  });

  it("opens it for a send, not for a control, and hands it back when the action ends", async () => {
    const opened = acquireActionDeps(deps, "sendMessage", "chat-saved");
    expect(opened.deps.store).toBe(saved);
    opened.release();
    expect(released).toEqual(["chat-saved"]);
    // A control of a running chat still needs a live one; unknown ids stay an error.
    expect(() => acquireActionDeps(deps, "cancel", "chat-saved")).toThrow(/not open/);
    expect(() => acquireActionDeps(deps, "sendMessage", "chat-gone")).toThrow(/not open/);

    // The router lets go even when the action fails (this stub has no controller).
    const router = createIpcActionRouter({
      deps,
      broadcastState: vi.fn(),
      broadcastSessionListUpdated: vi.fn(),
      resolveMemoryWorkspaceHash: () => "w"
    });
    await expect(router.execute("sendMessage", { text: "hi" }, "chat-saved")).rejects.toThrow();
    expect(released).toEqual(["chat-saved", "chat-saved"]);
  });
});

describe("an action on one chat keeps its chat across a focus change", () => {
  const chatA = new AgentStore({ sessionId: "chat-a" });
  const chatB = new AgentStore({ sessionId: "chat-b" });
  let focus = chatA;
  const controllers = { "chat-a": { name: "a" }, "chat-b": { name: "b" } };
  // Like the host's deps: the focused conversation behind getters.
  const deps = {
    get store() {
      return focus;
    },
    get agentController() {
      return focus === chatA ? controllers["chat-a"] : controllers["chat-b"];
    },
    sessionDeps: (id: string) =>
      id === "chat-a"
        ? { store: chatA, agentController: controllers["chat-a"] }
        : id === "chat-b"
          ? { store: chatB, agentController: controllers["chat-b"] }
          : null
  } as unknown as IpcServerDeps;

  it("binds a send or model change to the chat focused when it started", () => {
    for (const method of ["sendMessage", "setModel"]) {
      focus = chatA;
      const { deps: bound } = acquireActionDeps(deps, method);
      focus = chatB; // a switchSession lands while the action awaits
      expect(bound.store).toBe(chatA);
      expect(bound.agentController).toBe(controllers["chat-a"]);
    }
  });

  it("leaves focus-level methods on the live focus", () => {
    focus = chatA;
    const { deps: live } = acquireActionDeps(deps, "switchSession");
    focus = chatB;
    expect(live.store).toBe(chatB);
  });
});

describe("settings over the companion tier", () => {
  const settings = {
    provider: "anthropic",
    chatThinkingMode: "deep",
    anthropicApiKey: "sk-test-anthropic",
    braveApiKey: "brave-test-key",
    providerApiKeys: { groq: "gsk-test-groq" },
    customProviders: [
      { id: "lab", name: "Lab", baseUrl: "http://lab.invalid/v1", apiKey: "sk-test-lab" }
    ]
  };

  function routerFor(tier: "local" | "companion") {
    const updateSettings = vi.fn(async (_next: AppSettings) => {});
    const setDefaultModel = vi.fn(async () => {});
    const deps = {
      getSettings: () => ({ ...settings }),
      updateSettings,
      changeSettings: async (change: (current: AppSettings) => AppSettings) =>
        updateSettings(change({ ...settings } as unknown as AppSettings)),
      selectionStore: { setDefaultModel },
      store: new AgentStore()
    } as unknown as IpcServerDeps;
    const router = createIpcActionRouter({
      deps,
      clientAuthTier: tier,
      broadcastState: vi.fn(),
      broadcastSessionListUpdated: vi.fn(),
      resolveMemoryWorkspaceHash: () => "workspace"
    });
    return { router, updateSettings };
  }

  it("hands a companion no key material, and the Mac client the full settings", async () => {
    const phone = (await routerFor("companion").router.execute("getSettings", undefined)) as Record<
      string,
      unknown
    >;
    expect(JSON.stringify(phone)).not.toMatch(/sk-test|brave-test|gsk-test/);
    expect(phone.chatThinkingMode).toBe("deep");
    expect(phone.providerApiKeys).toEqual({ groq: "" });

    const mac = await routerFor("local").router.execute("getSettings", undefined);
    expect(mac).toEqual(settings);
  });

  it("rejects an unknown provider from a companion and accepts a catalog one", async () => {
    const { router, updateSettings } = routerFor("companion");
    await expect(
      router.execute("setModel", { model: "m", provider: "http://evil.invalid" })
    ).rejects.toMatchObject({ status: 400 });
    expect(updateSettings).not.toHaveBeenCalled();
    await expect(router.execute("setModel", { model: "m", provider: "openai" })).resolves.toEqual({
      success: true
    });
    expect(updateSettings).toHaveBeenCalledWith(
      expect.objectContaining({ defaultModel: "m", provider: "openai" })
    );
  });
});
