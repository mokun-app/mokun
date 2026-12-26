// Test support: a runtime context with fake run chats (a store and a composer
// per session) for the agent-run tests. The importing test file mocks
// `../ipc-session-deps.js`.
import { mkdirSync } from "node:fs";
import path from "node:path";

import { makeTempDir } from "@mokun/core/test-support";
import {
  AgentStore,
  PermissionPolicyEngine,
  recordAgentTrust,
  saveAgentDefinition,
  type AgentCatalogEntry,
  type AgentDefinitionInput
} from "@mokun/runtime";
import { vi } from "vitest";

import { saveChatProject } from "@mokun/runtime";
import type { GuiRuntimeContext } from "../gui-runtime-context.js";
import { openBackgroundSession } from "../ipc-session-deps.js";
import { loadProjectAgents } from "@mokun/runtime";
import { modelEndpoints } from "../model-endpoints.js";
import { focusedProject } from "@mokun/runtime";
import { runSessionsOf } from "../run-sessions.js";
import { createSettingsUpdater } from "../settings-apply.js";

export const MCP_TOOL = "mcp__linear__list_issues";

export interface Harness {
  ctx: GuiRuntimeContext;
  /** The project's MCP stack the runs read: which servers are connected. */
  mcpStack: { connected: string[]; tools: unknown[] };
  projectRoot: string;
  configDir: string;
  scopes: Map<
    string,
    {
      store: AgentStore;
      sendComposer: ReturnType<typeof vi.fn>;
      enqueued: Array<{ text: string }>;
      /** Phase of a queued item; `settledListeners` counts live `onSettled` listeners. */
      itemPhase?: "queued" | "running" | "gone";
      settledListeners?: { count: number };
      /** Listeners of `flushItems.onBegin`; tests call them to begin an item. */
      beginListeners?: Array<(id: string) => void>;
    }
  >;
  /** Attachment ids the fake registry knows, with their kind. */
  attachmentKinds: Map<string, "image" | "document">;
  attachmentCalls: { markSent: string[][]; releaseRun: string[][] };
  /** Run chats that were deleted: opening them yields nothing. */
  gone: Set<string>;
  /** The composer pick of each run chat at the moment its instruction was sent. */
  sentPicks: Map<string, { provider: string; model: string }>;
  activityListeners: Array<() => void>;
  /** Make every run chat's send wait; the returned function lets them all finish. */
  holdRuns(): () => void;
  created: Array<{ root: string | undefined; options: unknown }>;
}

function partitionAttachments(kinds: Harness["attachmentKinds"], ids: string[]) {
  const of = (kind: "image" | "document") =>
    ids.filter((id) => kinds.get(id) === kind).map((id) => ({ id }));
  return {
    images: of("image"),
    documents: of("document"),
    missing: ids.filter((id) => !kinds.has(id))
  };
}

type RunChat = NonNullable<ReturnType<Harness["scopes"]["get"]>>;

/** The one chat project of the tree, created on disk. */
function seedProject(base: string): { projectRoot: string; configDir: string } {
  const projectRoot = path.join(base, "project");
  const configDir = path.join(base, "config");
  mkdirSync(projectRoot, { recursive: true });
  mkdirSync(configDir, { recursive: true });
  saveChatProject(configDir, {
    id: "proj-a",
    name: "Project A",
    summary: "",
    rootPath: projectRoot,
    createdAt: 1,
    updatedAt: 1,
    documents: [],
    readOnlyPaths: []
  });
  return { projectRoot, configDir };
}

/** What `sessionHost.get` answers for a run chat: its store and a controller that records. */
function liveRunChat(id: string, scope: RunChat) {
  return {
    sessionId: id,
    store: scope.store,
    controller: {
      sendComposer: scope.sendComposer,
      enqueueComposerFollowUp: (item: { text: string }) => scope.enqueued.push(item),
      flushItems: {
        onBegin: (listener: (id: string) => void) => {
          const live = (scope.beginListeners ??= []);
          live.push(listener);
          return () => {
            live.splice(live.indexOf(listener), 1);
          };
        },
        onSettled: () => {
          const live = (scope.settledListeners ??= { count: 0 });
          live.count++;
          return () => {
            live.count--;
          };
        },
        phase: () => scope.itemPhase ?? ("queued" as const)
      }
    }
  };
}

function fakeSessionHost(scopes: Harness["scopes"], activityListeners: Array<() => void>) {
  return {
    hasFocus: () => false,
    liveScopes: () =>
      [...scopes.entries()].map(([id, scope]) => ({ sessionId: id, store: scope.store })),
    get: (id: string) => {
      const scope = scopes.get(id);
      return scope && liveRunChat(id, scope);
    },
    onActivityChange: (listener: () => void) => {
      activityListeners.push(listener);
      return () => {};
    }
  };
}

function fakeAttachments(
  attachmentKinds: Harness["attachmentKinds"],
  attachmentCalls: Harness["attachmentCalls"]
) {
  return {
    describe: (ids: string[]) =>
      ids
        .filter((id) => attachmentKinds.has(id))
        .map((id) => ({ id, kind: attachmentKinds.get(id) })),
    resolve: (ids: string[]) => Promise.resolve(partitionAttachments(attachmentKinds, ids)),
    markSent: (ids: string[]) => attachmentCalls.markSent.push(ids),
    releaseRun: (ids: string[]) => {
      attachmentCalls.releaseRun.push(ids);
      return Promise.resolve();
    }
  };
}

/** Opening a run chat in the background makes its store and records what it is sent. */
function mockBackgroundChats(
  chats: Pick<Harness, "scopes" | "gone" | "sentPicks">,
  gate: () => Promise<void> | null
): void {
  const { scopes, gone, sentPicks } = chats;
  vi.mocked(openBackgroundSession).mockImplementation((_ctx, sessionId) => {
    if (gone.has(sessionId)) return null;
    const known = scopes.get(sessionId);
    if (known) {
      const deps = { store: known.store, agentController: { sendComposer: known.sendComposer } };
      return { deps: deps as never, release: vi.fn() };
    }
    const store = new AgentStore({ sessionId });
    const sendComposer = vi.fn(async (text: string) => {
      await gate();
      const { activeProvider, activeModel } = store.getState();
      sentPicks.set(sessionId, { provider: activeProvider, model: activeModel });
      store.setState((prev) => ({
        ...prev,
        messages: [...prev.messages, { id: "u1", role: "user", text } as never]
      }));
    });
    scopes.set(sessionId, { store, sendComposer, enqueued: [] });
    return { deps: { store, agentController: { sendComposer } } as never, release: vi.fn() };
  });
}

export async function harness(): Promise<Harness> {
  const base = await makeTempDir("mokun-agent-runs-");
  // Folder triggers are allowed below the home folder only: the temp tree is the test's home.
  vi.stubEnv("HOME", base);
  const { projectRoot, configDir } = seedProject(base);
  const mcpStack = { connected: ["linear"], tools: [] as unknown[] };
  const mcpStacks = {
    rootFor: () => projectRoot,
    focusedRoot: () => projectRoot,
    peek: () => mcpStack,
    ensure: () => Promise.resolve(mcpStack)
  };
  const scopes: Harness["scopes"] = new Map();
  const gone = new Set<string>();
  const attachmentKinds: Harness["attachmentKinds"] = new Map();
  const attachmentCalls: Harness["attachmentCalls"] = { markSent: [], releaseRun: [] };
  const activityListeners: Array<() => void> = [];
  const created: Harness["created"] = [];
  const sentPicks: Harness["sentPicks"] = new Map();
  let counter = 0;
  let gate: Promise<void> | null = null;
  const ctx = {
    configDir,
    workspaceRoot: projectRoot,
    isChatMode: true,
    settings: {},
    modelEndpoints,
    focusedProjectRoot: () => focusedProject(ctx).root,
    mcpStacks,
    permissionPolicy: new PermissionPolicyEngine([]),
    doCreateSession: vi.fn((_skip: boolean, root?: string, options?: unknown) => {
      created.push({ root, options });
      counter += 1;
      return { sessionId: `run-${counter}` };
    }),
    projects: { get: () => ({ root: projectRoot }) },
    sessionHost: fakeSessionHost(scopes, activityListeners),
    attachments: fakeAttachments(attachmentKinds, attachmentCalls),
    ensureWorkspaceBoundaryReady: async () => {},
    ipcServer: { broadcastSessionListUpdated: vi.fn() }
  } as unknown as GuiRuntimeContext;
  ctx.runSessions = runSessionsOf(ctx);
  ctx.changeSettings = (change) => createSettingsUpdater(ctx).changeSettings(change);
  mockBackgroundChats({ scopes, gone, sentPicks }, () => gate);
  return {
    ctx,
    mcpStack,
    projectRoot,
    configDir,
    scopes,
    gone,
    attachmentKinds,
    attachmentCalls,
    sentPicks,
    activityListeners,
    holdRuns: () => {
      let release!: () => void;
      gate = new Promise<void>((resolve) => (release = resolve));
      return () => {
        release();
        gate = null;
      };
    },
    created
  };
}

export function saveAgent(
  h: Harness,
  source: "project" | "user",
  extra: Partial<AgentDefinitionInput> = {},
  /** The user saved it from Mokun (trusted); false = a file that arrived with a clone. */
  trusted = true
): AgentCatalogEntry {
  const name = extra.name ?? "morning";
  saveAgentDefinition({ workspaceRoot: h.projectRoot, configDir: h.configDir }, source, {
    name: "morning",
    description: "Summarize the tickets",
    prompt: "List open tickets by priority.",
    title: "Morning overview",
    ...extra
  });
  const entry = loadProjectAgents(h.ctx, { projectId: "p", root: h.projectRoot }).agents.find(
    (agent) => agent.name === name
  );
  if (!entry) throw new Error("agent not saved");
  if (trusted) recordAgentTrust(h.configDir, h.projectRoot, entry);
  return entry;
}

export const project = (h: Harness) => ({ projectId: "proj-a", root: h.projectRoot });
