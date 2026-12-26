import { afterEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";

import { type AppSettings } from "../settings/app-settings.js";
import { defaultSettings } from "../settings/default-settings.js";
import { IpcServer } from "./ipc-server.js";
import { ComposerAdmissionLedger } from "../agent/composer/composer-admission-ledger.js";
import { lightweightPatch } from "./state-patch.js";
import { makeTempDirSync } from "@mokun/core/test-support";

afterEach(() => {
  vi.useRealTimers();
});

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("IpcServer", () => {
  it("only emits lightweight patches when non-patchable state is unchanged", () => {
    const base = {
      messages: [],
      attachments: [],
      activeModel: "model",
      providerHealth: "healthy",
      mcpConnected: 0,
      mcpTotal: 0,
      generating: true,
      generationPhase: "working",
      generationNotice: undefined,
      chatAutoEnabled: undefined,
      activeSkills: undefined,
      activeSubAgents: [],
      todos: [],
      isPaused: false,
      sessionId: "session-1",
      streamingText: "",
      streamingReasoning: "",
      promptProgress: -1,
      tokensPerSecond: undefined,
      completionTokens: 0,
      isLoading: true,
      currentView: "chat",
      contextTokens: 0,
      maxContextTokens: 1000,
      activeTool: null,
      activeToolCallId: null,
      skillsVersion: 0,
      getAvailableModels: () => [],
      getWorkspaceSummary: () => "",
      workspaceRoot: "/tmp/mokun",
      pendingPermission: undefined,
      pendingUserInput: undefined,
      toolDiagnostics: {},
      chatThinkingCapabilities: {}
    };

    const volatileOnly = lightweightPatch(
      base as any,
      {
        ...base,
        streamingText: "hello"
      } as any
    );
    const questionChanged = lightweightPatch(
      base as any,
      {
        ...base,
        pendingUserInput: {
          id: "q1",
          question: "Which port?",
          options: [],
          allowFreeform: true,
          stepIndex: 0,
          stepCount: 1
        }
      } as any
    );

    expect(volatileOnly).toEqual({ streamingTextAppend: "hello" });
    expect(questionChanged).toBeNull();
  });

  it("acknowledges sendMessage without waiting for generation to finish", async () => {
    const generation = deferred<void>();
    const sendComposer = vi.fn(() => generation.promise);
    const state = { sessionId: "session-1", attachments: [], todos: [] };
    const server = new IpcServer({
      store: {
        getState: () => state,
        setState: vi.fn()
      } as any,
      agentController: {
        sendComposer
      } as any,
      docsyncController: {} as any,
      selectionStore: {} as any,
      gateway: {} as any,
      workspaceRoot: "/tmp/mokun",
      getAvailableModels: () => [],
      getWorkspaceSummary: () => ""
    } as any);

    const action = (server as any).actionRouter.execute("sendMessage", { text: "hello" });
    const result = await Promise.race([
      action,
      new Promise((resolve) => setTimeout(() => resolve("timed-out"), 20))
    ]);

    expect(result).toEqual({ success: true, queued: false });
    expect(sendComposer).toHaveBeenCalledWith("hello", {
      imageAttachments: [],
      documentAttachments: []
    });

    generation.resolve();
    await generation.promise;
  });

  it("admits a retried send (same clientMessageId) once and answers the retry as a duplicate", async () => {
    const generation = deferred<void>();
    const sendComposer = vi.fn(() => generation.promise);
    const state = { sessionId: "session-1", attachments: [], todos: [], generating: false };
    const server = new IpcServer({
      store: { getState: () => state, setState: vi.fn() } as any,
      agentController: { sendComposer, composerAdmissions: new ComposerAdmissionLedger() } as any,
      docsyncController: {} as any,
      selectionStore: {} as any,
      gateway: {} as any,
      workspaceRoot: "/tmp/mokun",
      getAvailableModels: () => [],
      getWorkspaceSummary: () => ""
    } as any);
    const router = (server as any).actionRouter;

    const first = await router.execute("sendMessage", { text: "hello", clientMessageId: "c-1" });
    const retry = await router.execute("sendMessage", { text: "hello", clientMessageId: "c-1" });

    expect(first).toEqual({ success: true, queued: false });
    expect(retry).toEqual({ success: true, queued: false, duplicate: true });
    expect(sendComposer).toHaveBeenCalledOnce();
    await expect(
      router.execute("sendMessage", { text: "hello", clientMessageId: 7 })
    ).rejects.toThrow(/clientMessageId/);

    // A caller that already gave up admits nothing; its retry later does.
    const gone = new AbortController();
    gone.abort();
    await expect(
      router.execute(
        "sendMessage",
        { text: "again", clientMessageId: "c-2" },
        undefined,
        gone.signal
      )
    ).rejects.toThrow(/abandoned/);
    expect(sendComposer).toHaveBeenCalledOnce();
    await router.execute("sendMessage", { text: "again", clientMessageId: "c-2" });
    expect(sendComposer).toHaveBeenCalledTimes(2);

    generation.resolve();
    await generation.promise;
  });

  it("forwards explicit image attachments to composer without requiring chat tools", async () => {
    const generation = deferred<void>();
    const imageAttachment = {
      id: "img-1",
      sessionId: "session-1",
      originalPath: "/tmp/screenshot.png",
      tempPath: "/tmp/mokun/screenshot.png",
      mimeType: "image/png",
      extension: ".png",
      sizeBytes: 1234,
      width: 800,
      height: 600,
      createdAt: Date.now()
    };
    const sendComposer = vi.fn(() => generation.promise);
    const state = { sessionId: "session-1", attachments: [], todos: [] };
    const attachments = {
      resolve: vi.fn(async (ids: string[]) => ({
        images: ids.includes("img-1") ? [imageAttachment] : [],
        documents: [],
        missing: []
      })),
      markSent: vi.fn(),
      releaseRun: vi.fn(async () => undefined),
      describe: vi.fn(() => [])
    };
    const server = new IpcServer({
      store: {
        getState: () => state,
        setState: vi.fn()
      } as any,
      agentController: {
        sendComposer
      } as any,
      docsyncController: {} as any,
      selectionStore: {} as any,
      gateway: {} as any,
      workspaceRoot: "/tmp/mokun",
      getAvailableModels: () => [],
      getWorkspaceSummary: () => "",
      attachments
    } as any);

    const result = await (server as any).actionRouter.execute("sendMessage", {
      text: "siehst du das?",
      attachments: ["img-1"]
    });

    expect(result).toEqual({ success: true, queued: false });
    expect(attachments.resolve).toHaveBeenCalledWith(["img-1"]);
    expect(sendComposer).toHaveBeenCalledWith("siehst du das?", {
      imageAttachments: [imageAttachment],
      documentAttachments: []
    });

    generation.resolve();
    await generation.promise;
  });

  it("adds multiple allowed commands without duplicate entries", async () => {
    let settings: AppSettings = {
      ...defaultSettings,
      allowedCommands: ["git"]
    };
    const updateSettings = vi.fn(async (next: AppSettings, _options?: unknown) => {
      settings = next;
    });
    const server = new IpcServer({
      store: {
        getState: vi.fn(),
        setState: vi.fn()
      } as any,
      agentController: {} as any,
      docsyncController: {} as any,
      selectionStore: {} as any,
      gateway: {} as any,
      workspaceRoot: "/tmp/mokun",
      getAvailableModels: () => [],
      getWorkspaceSummary: () => "",
      getSettings: () => settings,
      changeSettings: async (
        change: (current: AppSettings) => AppSettings,
        options?: { replaceAllowedCommands?: boolean }
      ) => updateSettings(change(settings), options)
    } as any);

    const result = await (server as any).actionRouter.execute("addAllowedCommands", {
      prefixes: [" npm ", "git", "", "npx", "npm"]
    });

    expect(result).toEqual({ success: true });
    expect(settings.allowedCommands).toEqual(["git", "npm", "npx"]);
  });

  it("returns false when addAllowedCommands cannot persist", async () => {
    const server = new IpcServer({
      store: {
        getState: vi.fn(),
        setState: vi.fn()
      } as any,
      agentController: {} as any,
      docsyncController: {} as any,
      selectionStore: {} as any,
      gateway: {} as any,
      workspaceRoot: "/tmp/mokun",
      getAvailableModels: () => [],
      getWorkspaceSummary: () => ""
    } as any);

    const result = await (server as any).actionRouter.execute("addAllowedCommands", {
      prefixes: ["sleep"]
    });

    expect(result).toEqual({ success: false, reason: "settings update unavailable" });
  });

  it("removes allowed command prefixes", async () => {
    let settings: AppSettings = {
      ...defaultSettings,
      allowedCommands: ["git", "sleep", "npm"]
    };
    const updateSettings = vi.fn(
      async (next: AppSettings, options?: { replaceAllowedCommands?: boolean }) => {
        settings = next;
        expect(options?.replaceAllowedCommands).toBe(true);
      }
    );
    const server = new IpcServer({
      store: {
        getState: vi.fn(),
        setState: vi.fn()
      } as any,
      agentController: {} as any,
      docsyncController: {} as any,
      selectionStore: {} as any,
      gateway: {} as any,
      workspaceRoot: "/tmp/mokun",
      getAvailableModels: () => [],
      getWorkspaceSummary: () => "",
      getSettings: () => settings,
      changeSettings: async (
        change: (current: AppSettings) => AppSettings,
        options?: { replaceAllowedCommands?: boolean }
      ) => updateSettings(change(settings), options)
    } as any);

    const result = await (server as any).actionRouter.execute("removeAllowedCommands", {
      prefixes: ["sleep"]
    });

    expect(result).toEqual({ success: true });
    expect(settings.allowedCommands).toEqual(["git", "npm"]);
  });

  it("does not resolve stale permission approvals", async () => {
    let resolved: boolean | undefined;
    const clearPendingPermission = vi.fn();
    const server = new IpcServer({
      store: {
        getState: () => ({
          pendingPermission: {
            toolCallId: "current-call",
            toolName: "shell_exec",
            reason: "run command",
            resolve: (allowed: boolean) => {
              resolved = allowed;
            }
          }
        }),
        setState: vi.fn(),
        clearPendingPermission
      } as any,
      agentController: {} as any,
      docsyncController: {} as any,
      selectionStore: {} as any,
      gateway: {} as any,
      workspaceRoot: "/tmp/mokun",
      getAvailableModels: () => [],
      getWorkspaceSummary: () => ""
    } as any);

    const stale = await (server as any).actionRouter.execute("resolvePermission", {
      allowed: true,
      toolCallId: "old-call"
    });
    const current = await (server as any).actionRouter.execute("resolvePermission", {
      allowed: true,
      toolCallId: "current-call"
    });

    expect(stale).toEqual({
      success: false,
      reason: "stale permission",
      error: "stale_ask"
    });
    expect(resolved).toEqual({ allowed: true });
    expect(current).toEqual({ success: true });
    expect(clearPendingPermission).toHaveBeenCalledTimes(1);
  });

  it("preserves assistant reasoning when loading a session into orchestrator history", async () => {
    const restoreHistory = vi.fn();
    const server = new IpcServer({
      store: {
        getState: vi.fn(),
        resetMessageCounter: vi.fn(),
        setState: vi.fn(),
        beginSession: vi.fn(),
        applySystemMessage: vi.fn(),
        applyNotice: vi.fn()
      } as any,
      agentController: {
        restoreHistory
      } as any,
      docsyncController: {} as any,
      selectionStore: {} as any,
      gateway: {} as any,
      workspaceRoot: "/tmp/mokun",
      getAvailableModels: () => [],
      getWorkspaceSummary: () => "",
      loadSession: () =>
        ({
          messages: [
            { role: "user", text: "build it" },
            {
              role: "assistant",
              text: "",
              toolCalls: [
                {
                  id: "call-1",
                  type: "function",
                  function: { name: "workspace_ls", arguments: "{}" }
                }
              ]
            },
            { role: "tool", text: "files", toolCallId: "call-1" },
            { role: "assistant", text: "done", reasoning: "I wrote the file." }
          ]
        }) as any
    } as any);

    const result = await (server as any).actionRouter.execute("loadSession", { id: "session-1" });

    expect(result).toEqual({ success: true });
    expect(restoreHistory).toHaveBeenCalledWith([
      { role: "user", content: "build it" },
      {
        role: "assistant",
        content: "",
        tool_calls: [
          {
            id: "call-1",
            type: "function",
            function: { name: "workspace_ls", arguments: "{}" }
          }
        ]
      },
      { role: "tool", content: "files", tool_call_id: "call-1" },
      { role: "assistant", content: "done", reasoning_content: "I wrote the file." }
    ]);
  });

  it("normalizes the current workspace path for memory listing and returns service results", async () => {
    const memoryService = {
      list: vi.fn(() => ({
        results: [
          {
            id: "memory-1",
            workspaceHash: "hash-current",
            category: "preference",
            topic: "editor",
            content: "Use tabs",
            confidence: 1,
            source: "agent",
            createdAt: 1,
            lastValidatedAt: 1,
            tags: []
          }
        ],
        totalCount: 1
      })),
      search: vi.fn()
    };
    const server = new IpcServer({
      store: {
        getState: vi.fn(),
        setState: vi.fn()
      } as any,
      agentController: {} as any,
      docsyncController: {} as any,
      selectionStore: {} as any,
      gateway: {} as any,
      workspaceRoot: "/tmp/mokun",
      workspaceHash: "hash-current",
      getAvailableModels: () => [],
      getWorkspaceSummary: () => "",
      memoryService: memoryService as any
    } as any);

    const result = await (server as any).actionRouter.execute("listMemories", {
      workspaceHash: "/tmp/mokun"
    });

    expect(memoryService.list).toHaveBeenCalledWith({
      workspaceHash: "hash-current",
      maxResults: 100,
      minConfidence: 0
    });
    expect(result).toEqual({
      memories: [
        expect.objectContaining({
          id: "memory-1",
          workspaceHash: "hash-current"
        })
      ],
      total: 1
    });
  });

  it("filters tombstoned memories from memory search results", async () => {
    const memoryService = {
      list: vi.fn(),
      search: vi.fn(() => ({
        results: [
          {
            id: "memory-1",
            workspaceHash: "hash-current",
            category: "preference",
            topic: "editor",
            content: "Use tabs",
            confidence: 1,
            source: "agent",
            createdAt: 1,
            lastValidatedAt: 1,
            tags: []
          }
        ],
        totalCount: 1
      }))
    };
    const server = new IpcServer({
      store: {
        getState: vi.fn(),
        setState: vi.fn()
      } as any,
      agentController: {} as any,
      docsyncController: {} as any,
      selectionStore: {} as any,
      gateway: {} as any,
      workspaceRoot: "/tmp/mokun",
      workspaceHash: "hash-current",
      getAvailableModels: () => [],
      getWorkspaceSummary: () => "",
      memoryService: memoryService as any
    } as any);

    await (server as any).actionRouter.execute("listMemories", {
      workspaceHash: "/tmp/mokun",
      search: "editor"
    });

    expect(memoryService.search).toHaveBeenCalledWith({
      workspaceHash: "hash-current",
      searchTerm: "editor",
      maxResults: 100,
      minConfidence: 0
    });
  });

  it("returns memory statistics directly for the normalized current workspace", async () => {
    const observability = {
      writes: 5,
      superseded: 1,
      duplicatesFlagged: 0,
      contradictionsFlagged: 0,
      staleDemoted: 0,
      compactedMerges: 2,
      retrievals: 9,
      zeroResultRetrievals: 1
    };
    const memoryService = {
      getStatistics: vi.fn(() => ({
        total: 3,
        byCategory: { decision: 2, preference: 1 }
      })),
      getObservability: vi.fn(() => observability)
    };
    const server = new IpcServer({
      store: {
        getState: vi.fn(),
        setState: vi.fn()
      } as any,
      agentController: {} as any,
      docsyncController: {} as any,
      selectionStore: {} as any,
      gateway: {} as any,
      workspaceRoot: "/tmp/mokun",
      workspaceHash: "hash-current",
      getAvailableModels: () => [],
      getWorkspaceSummary: () => "",
      memoryService: memoryService as any
    } as any);

    const result = await (server as any).actionRouter.execute("getMemoryStats", {
      workspaceHash: "/tmp/mokun"
    });

    expect(memoryService.getStatistics).toHaveBeenCalledWith("hash-current");
    expect(result).toEqual({
      total: 3,
      byCategory: { decision: 2, preference: 1 },
      observability
    });
  });

  it("updates an editable memory and returns the updated record", async () => {
    const memoryService = {
      update: vi.fn((input: { id: string; content?: string }) => ({
        id: input.id,
        workspaceHash: "hash-current",
        category: "fact",
        topic: "editor",
        content: input.content ?? "old",
        confidence: 1,
        source: "user",
        createdAt: 1,
        lastValidatedAt: 2,
        tags: ["edited"]
      }))
    };
    const server = new IpcServer({
      store: { getState: vi.fn(), setState: vi.fn() } as any,
      agentController: {} as any,
      docsyncController: {} as any,
      selectionStore: {} as any,
      gateway: {} as any,
      workspaceRoot: "/tmp/mokun",
      workspaceHash: "hash-current",
      getAvailableModels: () => [],
      getWorkspaceSummary: () => "",
      memoryService: memoryService as any
    } as any);

    const result = await (server as any).actionRouter.execute("updateMemory", {
      id: "memory-1",
      content: "Use spaces",
      tags: [" frontend ", ""]
    });

    expect(memoryService.update).toHaveBeenCalledWith({
      id: "memory-1",
      content: "Use spaces",
      tags: ["frontend"]
    });
    expect(result).toEqual({
      success: true,
      memory: expect.objectContaining({ id: "memory-1", content: "Use spaces" })
    });
  });

  it("reports failure when updating a missing memory", async () => {
    const memoryService = { update: vi.fn(() => undefined) };
    const server = new IpcServer({
      store: { getState: vi.fn(), setState: vi.fn() } as any,
      agentController: {} as any,
      docsyncController: {} as any,
      selectionStore: {} as any,
      gateway: {} as any,
      workspaceRoot: "/tmp/mokun",
      workspaceHash: "hash-current",
      getAvailableModels: () => [],
      getWorkspaceSummary: () => "",
      memoryService: memoryService as any
    } as any);

    const result = await (server as any).actionRouter.execute("updateMemory", {
      id: "missing",
      content: "x"
    });
    expect(result).toEqual({ success: false, error: "Memory not found" });
  });

  it("clears all live memories for the normalized workspace", async () => {
    const memoryService = {
      list: vi.fn(() => ({ results: [{ id: "a" }, { id: "b" }], totalCount: 2 })),
      softDelete: vi.fn(() => true),
      hardDelete: vi.fn(() => true)
    };
    const server = new IpcServer({
      store: { getState: vi.fn(), setState: vi.fn() } as any,
      agentController: {} as any,
      docsyncController: {} as any,
      selectionStore: {} as any,
      gateway: {} as any,
      workspaceRoot: "/tmp/mokun",
      workspaceHash: "hash-current",
      getAvailableModels: () => [],
      getWorkspaceSummary: () => "",
      memoryService: memoryService as any
    } as any);

    const result = await (server as any).actionRouter.execute("clearMemories", {
      workspaceHash: "/tmp/mokun"
    });

    expect(memoryService.list).toHaveBeenCalledWith({
      workspaceHash: "hash-current",
      maxResults: 100_000,
      minConfidence: 0
    });
    expect(memoryService.softDelete).toHaveBeenCalledTimes(2);
    expect(result).toEqual({ success: true, count: 2 });
  });
});

describe("IpcServer companion networking/auth", () => {
  function makeServer(options?: {
    authToken?: string;
    bindHost?: string;
    clientAuthTier?: "local" | "companion";
    localLibrary?: { status: () => unknown };
  }) {
    const deps = {
      ...(options?.localLibrary ? { localLibrary: options.localLibrary } : {}),
      store: {
        // An accepted WS connection snapshots the whole state, which resolves
        // the model profile — an empty `{}` state throws there.
        getState: () => ({ activeModel: "test-model", messages: [], attachments: [], todos: [] }),
        setState: vi.fn(),
        subscribe: () => () => {}
      },
      // A WS connection that is actually accepted builds a full state
      // snapshot, which reaches into the controller — the HTTP-only tests
      // never got that far.
      agentController: { getToolDiagnostics: () => ({}) },
      docsyncController: {},
      selectionStore: {},
      gateway: {},
      workspaceRoot: "/tmp/mokun",
      getAvailableModels: () => [],
      getWorkspaceSummary: () => ""
    } as any;
    return new IpcServer(deps, 0, options);
  }

  it("defaults to localhost bind and per-start token; honors companion overrides", () => {
    const defaults = makeServer();
    expect((defaults as any).bindHost).toBe("127.0.0.1");
    expect(defaults.getAuthToken()).toMatch(/[0-9a-f-]{36}/);

    const companion = makeServer({ authToken: "stable-companion-secret", bindHost: "0.0.0.0" });
    expect((companion as any).bindHost).toBe("0.0.0.0");
    expect(companion.getAuthToken()).toBe("stable-companion-secret");
  });

  it("authenticates a WebSocket by header, by legacy query, and rejects neither", async () => {
    // The token moved out of the URL (proxy/server logs, crash reports) into the
    // upgrade header. The query form has to keep working or an older companion
    // build can no longer connect.
    const server = makeServer({ authToken: "stable-companion-secret" });
    const port = await server.start();

    // The HTTP upgrade itself always succeeds — the server rejects afterwards by
    // closing with 4401. So "open" alone proves nothing; a connection counts as
    // accepted only if it is still open a moment later.
    const connect = (init: { header?: string; query?: string }) =>
      new Promise<{ accepted: boolean; code?: number }>((resolve) => {
        const suffix = init.query ? `?token=${init.query}` : "";
        const ws = new WebSocket(`ws://127.0.0.1:${port}/${suffix}`, {
          ...(init.header ? { headers: { "X-Mokun-Token": init.header } } : {})
        } as never);
        let settled = false;
        const done = (result: { accepted: boolean; code?: number }) => {
          if (settled) return;
          settled = true;
          try {
            ws.close();
          } catch {
            /* already closed */
          }
          resolve(result);
        };
        ws.on("close", (code: number) => done({ accepted: false, code }));
        ws.on("error", () => done({ accepted: false }));
        ws.on("open", () => setTimeout(() => done({ accepted: true }), 150));
      });

    try {
      expect((await connect({ header: "stable-companion-secret" })).accepted).toBe(true);
      expect((await connect({ query: "stable-companion-secret" })).accepted).toBe(false);
      const prev = process.env.MOKUN_WS_QUERY_TOKEN;
      process.env.MOKUN_WS_QUERY_TOKEN = "1";
      expect((await connect({ query: "stable-companion-secret" })).accepted).toBe(true);
      if (prev === undefined) delete process.env.MOKUN_WS_QUERY_TOKEN;
      else process.env.MOKUN_WS_QUERY_TOKEN = prev;
      const rejected = await connect({ header: "wrong-secret" });
      expect(rejected.accepted).toBe(false);
      expect(rejected.code).toBe(4401);
    } finally {
      server.stop();
    }
  });

  it("answers /api/activity with what runs, and demands the token", async () => {
    const row = { id: "acme/Finch-9B-GGUF:Q4_0", name: "Finch 9B", bytes: 1, totalBytes: 9 };
    const server = makeServer({
      authToken: "activity-secret",
      localLibrary: {
        status: () => ({ phase: "off", downloads: [{ ...row, phase: "running" }] })
      }
    });
    const port = await server.start();
    try {
      const url = `http://127.0.0.1:${port}/api/activity`;
      expect((await fetch(url)).status).not.toBe(200);
      const res = await fetch(url, { headers: { "X-Mokun-Token": "activity-secret" } });
      expect(await res.json()).toEqual({ busy: false, downloading: true });
    } finally {
      server.stop();
    }
  });

  it("serves state in the UI language the client renders its chrome in", async () => {
    const server = makeServer({ authToken: "locale-secret" });
    const port = await server.start();
    const firstFrame = (headers: Record<string, string>) =>
      new Promise<{ type: string; data: { uiLocale: string } }>((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/`, {
          headers: { "X-Mokun-Token": "locale-secret", ...headers }
        } as never);
        ws.on("message", (data: Buffer) => {
          resolve(JSON.parse(data.toString()));
          ws.close();
        });
        ws.on("error", reject);
      });
    const stateOver = async (headers: Record<string, string>) => {
      const res = await fetch(`http://127.0.0.1:${port}/api/state`, {
        headers: { "X-Mokun-Token": "locale-secret", ...headers }
      });
      return ((await res.json()) as { uiLocale: string }).uiLocale;
    };
    try {
      expect((await firstFrame({ "X-Mokun-Ui-Locale": "de-DE" })).data.uiLocale).toBe("de");
      expect((await firstFrame({})).data.uiLocale).toBe("en");
      expect((await firstFrame({ "X-Mokun-Ui-Locale": "xx-not-carried" })).data.uiLocale).toBe(
        "en"
      );
      expect(await stateOver({ "X-Mokun-Ui-Locale": "de" })).toBe("de");
      expect(await stateOver({})).toBe("en");
    } finally {
      server.stop();
    }
  });

  it("serves rendered artifacts with a no-phone-home CSP and nosniff", async () => {
    const { mkdirSync, writeFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const root = makeTempDirSync("mokun-artifact-csp-");
    const sid = "11111111-2222-4333-8444-555555555555";
    const dir = join(root, "chats", sid, "artifacts");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "report.html"), "<img src=https://x.example/p.gif>");
    writeFileSync(join(dir, "notes.txt"), "plain");
    const server = makeServer({ authToken: "artifact-secret" });
    (server as any).deps.resolveChatProjectRoots = () => [root];
    const port = await server.start();
    try {
      const headers = { "X-Mokun-Token": "artifact-secret" };
      const html = await fetch(
        `http://127.0.0.1:${port}/api/artifacts/${sid}/artifacts/report.html`,
        {
          headers
        }
      );
      expect(html.status).toBe(200);
      expect(html.headers.get("content-security-policy")).toContain("img-src 'self' data: blob:");
      expect(html.headers.get("content-security-policy")).toContain("connect-src 'none'");
      expect(html.headers.get("x-content-type-options")).toBe("nosniff");
      const text = await fetch(
        `http://127.0.0.1:${port}/api/artifacts/${sid}/artifacts/notes.txt`,
        {
          headers
        }
      );
      expect(text.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
      expect(text.headers.get("access-control-allow-origin")).toBe("*");
      const design = await fetch(
        `http://127.0.0.1:${port}/api/artifacts/${sid}/artifacts/report.html?view=design`,
        { headers }
      );
      expect(design.headers.get("cache-control")).toBe("no-store");
      expect(design.headers.get("content-security-policy")).toContain(
        "script-src 'self' 'unsafe-inline'"
      );
      expect(await design.text()).toContain("<script data-mokun-design-preview>");
      const missingVersion = await fetch(
        `http://127.0.0.1:${port}/api/artifacts/${sid}/artifacts/report.html?view=design&version=nope`,
        { headers }
      );
      expect(missingVersion.status).toBe(404);
    } finally {
      server.stop();
    }
  });

  it("serves the draft of a page the chat is still writing under the page's policy", async () => {
    const { mkdirSync } = await import("node:fs");
    const { join } = await import("node:path");
    const { bindDesignDraft, DesignPageDraft } = await import("../agent/design-page-draft.js");
    const root = makeTempDirSync("mokun-artifact-draft-");
    const sid = "11111111-2222-4333-8444-555555555555";
    mkdirSync(join(root, "chats", sid, "artifacts", "cafe"), { recursive: true });
    const ref = "artifacts/cafe/cafe.html";
    const store = { getState: () => ({ sessionId: sid }) };
    const draft = new DesignPageDraft({ chatRoot: join(root, "chats", sid) });
    draft.observe(
      "c1",
      "workspace_create",
      JSON.stringify({ path: ref, content: "<html><head></head><body><h1>Cafe</h1><p>Half a pa" })
    );
    bindDesignDraft(store, draft);
    const server = makeServer({ authToken: "draft-secret" });
    (server as any).deps.resolveChatProjectRoots = () => [root];
    (server as any).deps.sessionDeps = (id: string) => (id === sid ? { store } : null);
    const port = await server.start();
    const url = (query: string) => `http://127.0.0.1:${port}/api/artifacts/${sid}/${ref}${query}`;
    try {
      const headers = { "X-Mokun-Token": "draft-secret" };
      const drafted = await fetch(url("?view=design&draft=1"), { headers });
      expect(drafted.status).toBe(200);
      expect(drafted.headers.get("content-type")).toContain("text/html");
      expect(drafted.headers.get("cache-control")).toBe("no-store");
      expect(drafted.headers.get("content-security-policy")).toContain("connect-src 'none'");
      expect(drafted.headers.get("content-security-policy")).toContain(
        "script-src 'self' 'unsafe-inline'"
      );
      const body = await drafted.text();
      expect(body).toContain("<h1>Cafe</h1>");
      expect(body).toContain("<script data-mokun-design-preview>");
      expect((await fetch(url("?view=design"), { headers })).status).toBe(404);
      expect((await fetch(url(""), { headers })).status).toBe(404);
      expect((await fetch(url("?view=design&draft=1"))).status).toBe(401);
      draft.end("c1");
      expect((await fetch(url("?view=design&draft=1"), { headers })).status).toBe(404);
    } finally {
      server.stop();
    }
  });

  it("serves a working-folder page through @fs/ only inside the session's preview roots", async () => {
    const { mkdirSync, writeFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const folder = makeTempDirSync("mokun-artifact-fs-");
    const elsewhere = makeTempDirSync("mokun-artifact-fs-out-");
    const sid = "11111111-2222-4333-8444-555555555555";
    mkdirSync(join(folder, "site"), { recursive: true });
    writeFileSync(join(folder, "site", "index.html"), "<html><head></head><body>x</body></html>");
    writeFileSync(join(elsewhere, "other.html"), "nope");
    const server = makeServer({ authToken: "fs-secret" });
    // A code runtime: no chat project roots, the session's folder is a preview root.
    (server as any).deps.resolveChatProjectRoots = undefined;
    (server as any).deps.getPreviewRoots = (id?: string) => (id === sid ? [folder] : []);
    const port = await server.start();
    const url = (abs: string, query = "") =>
      `http://127.0.0.1:${port}/api/artifacts/${sid}/@fs${abs
        .split("/")
        .map(encodeURIComponent)
        .join("/")}${query}`;
    try {
      const headers = { "X-Mokun-Token": "fs-secret" };
      const page = await fetch(url(join(folder, "site", "index.html"), "?view=design"), {
        headers
      });
      expect(page.status).toBe(200);
      expect(page.headers.get("content-security-policy")).toContain("connect-src 'none'");
      expect(await page.text()).toContain("<script data-mokun-design-preview>");
      const outside = await fetch(url(join(elsewhere, "other.html")), { headers });
      expect(outside.status).toBe(404);
      const listing = await fetch(`http://127.0.0.1:${port}/api/artifacts/${sid}`, { headers });
      expect(listing.status).toBe(404);
    } finally {
      server.stop();
    }
  });

  it("refuses the diagnostics export on the listener the phone proxy forwards to", async () => {
    // A throwaway home, so a bundle would never hold this machine's own logs.
    vi.stubEnv("HOME", makeTempDirSync("mokun-diag-tier-home-"));
    const server = makeServer({ authToken: "diag-secret", clientAuthTier: "companion" });
    const port = await server.start();
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/diagnostics/export`, {
        headers: { "X-Mokun-Token": "diag-secret" }
      });
      expect(response.status).toBe(403);
    } finally {
      server.stop();
      vi.unstubAllEnvs();
    }
  });

  it("refuses @fs/ to a companion client even inside the chat's preview roots", async () => {
    const { mkdirSync, writeFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const folder = makeTempDirSync("mokun-artifact-fs-companion-");
    const sid = "11111111-2222-4333-8444-555555555555";
    mkdirSync(join(folder, "site"), { recursive: true });
    writeFileSync(join(folder, "site", "index.html"), "<html><head></head><body>x</body></html>");
    const server = makeServer({ authToken: "fs-secret", clientAuthTier: "companion" });
    (server as any).deps.resolveChatProjectRoots = undefined;
    (server as any).deps.getPreviewRoots = (id?: string) => (id === sid ? [folder] : []);
    const port = await server.start();
    try {
      const abs = join(folder, "site", "index.html");
      const response = await fetch(
        `http://127.0.0.1:${port}/api/artifacts/${sid}/@fs${abs
          .split("/")
          .map(encodeURIComponent)
          .join("/")}`,
        { headers: { "X-Mokun-Token": "fs-secret" } }
      );
      expect(response.status).toBe(404);
    } finally {
      server.stop();
    }
  });

  it("scopes @fs/ to the requested chat's own roots and answers every type with a policy", async () => {
    const { mkdirSync, writeFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const folder = makeTempDirSync("mokun-artifact-scope-folder-");
    const workspace = makeTempDirSync("mokun-artifact-scope-workspace-");
    const chatA = "aaaaaaaa-2222-4333-8444-555555555555";
    const chatB = "bbbbbbbb-2222-4333-8444-555555555555";
    const madeUp = "cccccccc-2222-4333-8444-555555555555";
    mkdirSync(join(folder, "site"), { recursive: true });
    writeFileSync(join(folder, "site", "feed.xml"), "<x/>");
    writeFileSync(join(folder, ".env"), "KEY=1");
    mkdirSync(join(workspace, "chats", chatB, "artifacts"), { recursive: true });
    writeFileSync(join(workspace, "chats", chatB, "artifacts", "b.html"), "<p>b</p>");
    const server = makeServer({ authToken: "scope-secret" });
    (server as any).deps.resolveChatProjectRoots = () => [workspace];
    (server as any).deps.getPreviewRoots = (id?: string) => (id === chatA ? [folder] : []);
    const port = await server.start();
    const fsUrl = (sid: string, abs: string) =>
      `http://127.0.0.1:${port}/api/artifacts/${sid}/@fs${abs.split("/").map(encodeURIComponent).join("/")}`;
    try {
      const headers = { "X-Mokun-Token": "scope-secret" };
      const xml = await fetch(fsUrl(chatA, join(folder, "site", "feed.xml")), { headers });
      expect(xml.status).toBe(200);
      expect(xml.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
      expect((await fetch(fsUrl(chatA, join(folder, ".env")), { headers })).status).toBe(404);
      expect(
        (await fetch(fsUrl(chatB, join(folder, "site", "feed.xml")), { headers })).status
      ).toBe(404);
      expect(
        (await fetch(fsUrl(madeUp, join(folder, "site", "feed.xml")), { headers })).status
      ).toBe(404);
      expect(
        (
          await fetch(fsUrl(chatA, join(workspace, "chats", chatB, "artifacts", "b.html")), {
            headers
          })
        ).status
      ).toBe(404);
      const listing = await fetch(`http://127.0.0.1:${port}/api/artifacts/${madeUp}`, { headers });
      expect(listing.status).toBe(404);
      const own = await fetch(`http://127.0.0.1:${port}/api/artifacts/${chatB}`, { headers });
      expect(own.status).toBe(200);
      expect(own.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
    } finally {
      server.stop();
    }
  });

  it("accepts the configured token and rejects a wrong one (timing-safe path)", async () => {
    const server = makeServer({ authToken: "stable-companion-secret" });
    const port = await server.start();
    try {
      const ok = await fetch(`http://127.0.0.1:${port}/health`, {
        headers: { "X-Mokun-Token": "stable-companion-secret" }
      });
      expect(ok.status).toBe(200);
      const body = (await ok.json()) as { ok: boolean; protocolVersion: number; host: string };
      expect(body.ok).toBe(true);
      expect(body.host).toBe(process.platform === "darwin" ? "mac" : "pc");

      const bad = await fetch(`http://127.0.0.1:${port}/health`, {
        headers: { "X-Mokun-Token": "wrong" }
      });
      expect(bad.status).toBe(401);

      const missing = await fetch(`http://127.0.0.1:${port}/health`);
      expect(missing.status).toBe(401);
    } finally {
      server.stop();
    }
  });

  it("never locks out the loopback peer: a failure flood can't shut out the GUI", async () => {
    // Every local process (a web page's no-cors fetch, the agent's own browser
    // pane) is 127.0.0.1 too — an address-keyed lockout there is a DoS lever.
    const server = makeServer({ authToken: "stable-companion-secret" });
    const port = await server.start();
    try {
      for (let i = 0; i < 15; i++) {
        const res = await fetch(`http://127.0.0.1:${port}/health`, {
          headers: { "X-Mokun-Token": `wrong-${i}` }
        });
        expect(res.status).toBe(401);
      }
      const ok = await fetch(`http://127.0.0.1:${port}/health`, {
        headers: { "X-Mokun-Token": "stable-companion-secret" }
      });
      expect(ok.status).toBe(200);

      const wsAccepted = await new Promise<boolean>((resolve) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/`, {
          headers: { "X-Mokun-Token": "stable-companion-secret" }
        } as never);
        let settled = false;
        const done = (accepted: boolean) => {
          if (settled) return;
          settled = true;
          ws.close();
          resolve(accepted);
        };
        ws.on("close", () => done(false));
        ws.on("error", () => done(false));
        ws.on("open", () => setTimeout(() => done(true), 150));
      });
      expect(wsAccepted).toBe(true);
    } finally {
      server.stop();
    }
  });

  it("emits audit events for auth failures; hook errors never break serving", async () => {
    const events: Array<{ type: string; remote: string; at: number; detail?: string }> = [];
    const deps = {
      store: { getState: () => ({}), setState: vi.fn(), subscribe: () => () => {} },
      agentController: {},
      docsyncController: {},
      selectionStore: {},
      gateway: {},
      workspaceRoot: "/tmp/mokun",
      getAvailableModels: () => [],
      getWorkspaceSummary: () => ""
    } as any;
    const server = new IpcServer(deps, 0, {
      authToken: "stable-companion-secret",
      onAuditEvent: (event) => {
        events.push(event);
        throw new Error("hook boom"); // must be swallowed
      }
    });
    const port = await server.start();
    try {
      for (let i = 0; i < 10; i++) {
        await fetch(`http://127.0.0.1:${port}/health`, {
          headers: { "X-Mokun-Token": "wrong" }
        });
      }
      const fails = events.filter((event) => event.type === "auth_fail");
      expect(fails).toHaveLength(10);
      expect(fails[0]!.remote).toBeTruthy();
      expect(fails[0]!.at).toBeGreaterThan(0);
      // Loopback is audited but never locked (lockouts: ipc-auth-throttle.test.ts).
      expect(events.filter((event) => event.type === "lockout")).toHaveLength(0);

      // The throwing hook must not have broken request serving.
      const ok = await fetch(`http://127.0.0.1:${port}/health`, {
        headers: { "X-Mokun-Token": "stable-companion-secret" }
      });
      expect(ok.status).toBe(200);
    } finally {
      server.stop();
    }
  });
});
