// Test support: a `GuiRuntimeContext` with a real `SessionHost`, real stores,
// controllers, executors and checkpoints, and a scripted provider. Enough of
// the composition root for session scopes to run concurrently in a test.
import { mkdirSync } from "node:fs";
import path from "node:path";
import { vi } from "vitest";
import {
  ContextWindowCache,
  getSessionsDir,
  MediaService,
  ModelDiscoveryService,
  ModelSelectionStore,
  PermissionPolicyEngine,
  ReasoningCapabilityCache,
  RoleGatewayRegistry,
  SkillService,
  defaultProviderId,
  defaultSettings,
  type ChatCompletionChunk,
  type ChatCompletionRequest,
  type ProviderGateway
} from "@mokun/runtime";
import { makeTempDirSync } from "@mokun/core/test-support";

import { createAttachmentRegistry } from "../attachment-wiring.js";
import { FolderManifestCache } from "@mokun/runtime";
import type { GuiRuntimeContext } from "../gui-runtime-context.js";
import { ProjectContexts } from "@mokun/runtime";
import { installFocusedSessionView, SessionHost } from "../session-host.js";
import { openBootSession } from "../chat-project-open.js";
import { setupSessionLifecycle } from "../session-lifecycle.js";
import { UnsavedSessionStash } from "../unsaved-session-stash.js";

/** Every user message of a request (the conversation's own questions plus harness tails). */
export function userText(request: ChatCompletionRequest): string {
  return request.messages
    .filter((m) => m.role === "user")
    .map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content)))
    .join("\n");
}

/** What the scripted provider answers for one request (`null` = plain text reply). */
export type ScriptedReply =
  { content: string } | { toolCall: { name: string; args: unknown } } | { fail: string };

/**
 * A provider whose streamed replies are held until the test releases them,
 * per conversation: each request's user messages name its chat.
 */
export class GatedGateway implements ProviderGateway {
  readonly requests: ChatCompletionRequest[] = [];
  private readonly gates = new Map<string, () => void>();
  private readonly waiting = new Map<string, Promise<void>>();

  private markAsked: () => void = () => undefined;
  /** Resolves with the first streamed request. */
  readonly asked = new Promise<void>((resolve) => {
    this.markAsked = resolve;
  });

  constructor(private readonly reply: (request: ChatCompletionRequest) => ScriptedReply) {}

  /** Hold every reply whose user messages contain `marker` until `release(marker)`. */
  hold(marker: string): void {
    this.waiting.set(
      marker,
      new Promise<void>((resolve) => {
        this.gates.set(marker, resolve);
      })
    );
  }

  release(marker: string): void {
    this.gates.get(marker)?.();
    this.gates.delete(marker);
    this.waiting.delete(marker);
  }

  listModels(): Promise<[]> {
    return Promise.resolve([]);
  }

  createChatCompletion(): Promise<never> {
    return Promise.resolve({
      id: "fixture",
      model: "fixture",
      choices: [{ index: 0, message: { role: "assistant", content: "" }, finish_reason: "stop" }]
    } as never);
  }

  async *streamChatCompletion(
    request: ChatCompletionRequest,
    _telemetry?: unknown,
    signal?: AbortSignal
  ): AsyncGenerator<ChatCompletionChunk> {
    this.requests.push(request);
    this.markAsked();
    const text = userText(request);
    for (const [marker, gate] of this.waiting) {
      if (!text.includes(marker)) continue;
      // A cancelled run stops waiting, like a real provider's aborted request.
      await Promise.race([
        gate,
        new Promise<void>((resolve) => signal?.addEventListener("abort", () => resolve()))
      ]);
      if (signal?.aborted) throw new Error("aborted");
    }
    const reply = this.reply(request);
    if ("fail" in reply) throw new Error(reply.fail);
    if ("content" in reply) {
      yield { choices: [{ index: 0, delta: { content: reply.content }, finish_reason: null }] };
      yield { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] };
      return;
    }
    yield {
      choices: [
        {
          index: 0,
          delta: {
            tool_calls: [
              {
                index: 0,
                id: `call-${this.requests.length}`,
                type: "function",
                function: {
                  name: reply.toolCall.name,
                  arguments: JSON.stringify(reply.toolCall.args)
                }
              }
            ]
          } as never,
          finish_reason: null
        }
      ]
    };
    yield { choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] };
  }

  ping(): Promise<boolean> {
    return Promise.resolve(true);
  }

  updateConfig(): void {
    /* no transport */
  }
}

/** A project stack with nothing configured: what a chat sees before its servers load. */
const idleMcpStack = {
  connected: [] as string[],
  total: 0,
  surface: () => ({
    tools: [],
    pinned: [],
    configured: [],
    connected: [],
    disabledNames: [],
    disabledTools: {}
  })
};

export interface SessionHostFixture {
  ctx: GuiRuntimeContext;
  root: string;
  gateway: GatedGateway;
}

/** Boot a code-mode runtime context around `gateway`; the boot session is focused. */
export function createSessionHostFixture(gateway: GatedGateway): SessionHostFixture {
  const home = makeTempDirSync("mokun-session-host-");
  vi.stubEnv("HOME", home);
  vi.stubEnv("MOKUN_KV_SLOT_FLUSH", "off");
  const root = path.join(home, "repo");
  const configDir = path.join(home, ".mokun-config");
  mkdirSync(root, { recursive: true });
  mkdirSync(configDir, { recursive: true });
  const settings = {
    ...defaultSettings,
    provider: "lmstudio",
    defaultModel: "fixture-model"
  };

  const ctx = {
    workspaceRoot: root,
    configDir,
    isChatMode: false,
    guiMode: "code",
    workspaceHash: "fixture",
    settings,
    persistProjectSettings: () => {},
    sessionsDir: getSessionsDir(),
    activeGateway: gateway,
    gateway,
    roleGateways: new RoleGatewayRegistry(
      () => ctx.settings,
      () => gateway
    ),
    modelDiscovery: new ModelDiscoveryService({
      resolveGateway: (provider) => ctx.roleGateways.gatewayForProvider(provider),
      defaultProvider: () => defaultProviderId(ctx.settings)
    }),
    selectionStore: new ModelSelectionStore(
      path.join(configDir, "selection.json"),
      "fixture-model"
    ),
    reasoningCapabilityCache: new ReasoningCapabilityCache(),
    contextWindowCache: new ContextWindowCache(),
    permissionPolicy: new PermissionPolicyEngine([]),
    folderManifestCache: new FolderManifestCache(),
    skillService: new SkillService({
      enabled: true,
      tokenBudget: 10_000,
      maxSkillsPerTurn: 5,
      discoveryDirs: []
    }),
    memoryInjector: undefined,
    memoryService: undefined,
    docsyncController: { service: null },
    hookRunner: null,
    mcpStacks: {
      rootFor: () => root,
      focusedRoot: () => root,
      stackFor: () => idleMcpStack,
      peek: () => undefined,
      peekFor: () => undefined,
      ensure: () => Promise.resolve(idleMcpStack),
      roots: () => [],
      reload: async () => {},
      reloadAll: async () => {},
      unavailableServers: () => [],
      isReadOnly: () => false,
      renderPrompt: () => Promise.resolve(""),
      notifyRootsChanged: () => {},
      disconnectAll: async () => {},
      shutdown: async () => {}
    },
    workspaceSummary: "root: fixture\nproject: code",
    getWorkspaceSummary: () => "root: fixture\nproject: code",
    toonDelimiterChar: () => ",",
    pendingWorktreeBySession: new Map(),
    unsavedSessions: new UnsavedSessionStash(),
    abortIdlePromptFork: () => {},
    debounceIdleForkPass: () => {},
    scheduleIdleForkPass: () => {},
    scheduleMemoryConsolidation: () => {},
    // Saves publish the list change over this; the fixture records the calls.
    ipcServer: {
      broadcastSessionListUpdated: vi.fn(),
      broadcastState: () => {}
    }
  } as unknown as GuiRuntimeContext;
  ctx.projects = new ProjectContexts(ctx, root);
  installFocusedSessionView(ctx, new SessionHost(ctx));
  ctx.mediaService = new MediaService(configDir, root);
  ctx.attachments = createAttachmentRegistry(ctx);
  setupSessionLifecycle(ctx);
  openBootSession(ctx);
  return { ctx, root, gateway };
}
