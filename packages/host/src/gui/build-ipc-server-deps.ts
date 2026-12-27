// ── IpcServer dependency assembly ───────────────────────────────────────────
// Builds the (large) `IpcServerDeps` object the Swift GUI / companion talks
// to over HTTP+WS. Every field is either a direct `ctx` passthrough or a small
// adapter closure — the actual behavior lives in the owning module
// (session-lifecycle, mcp-lifecycle, settings-apply, ...); the `ipc-deps-*`
// modules group the adapters by processor domain and this file only assembles
// them around the focus-level core.
import path from "node:path";
import {
  loadSession,
  noteSuppressedError,
  sessionGrantPaths,
  TurnFidelityPlane,
  unknownErrorMessage,
  type IpcServerDeps,
  type SessionData
} from "@mokun/runtime";
import { createAgentsHost } from "@mokun/runtime";
import { workbenchIpcDeps } from "./workbench-wiring.js";
import {
  effectiveWorkingFolder,
  memoryEnabledFor,
  namedProjectMemory,
  namedProjectRoot
} from "@mokun/runtime";
import {
  focusedFilesRevision,
  followFocusedProjectFeed,
  notifyProjectFilesChanged
} from "./project-feed.js";
import { focusedSessionIpcDeps } from "./ipc-session-deps.js";
import { focusedProjectOf, hostFocusCell, type FocusCell } from "./focus-cell.js";
import {
  chatProjectRootFor,
  chatProjectRootOfSession,
  getEffectiveWorkspaceRoot
} from "./session-worktree-wiring.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import type { SettingsUpdater } from "./settings-apply.js";
import { deliverPendingBrief, openChatProjectById } from "./design-brief-delivery.js";
import { inspectorIpcDeps } from "./ipc-deps-inspector.js";
import { mcpIpcDeps } from "./ipc-deps-mcp.js";
import { mcpBundleIpcDeps } from "./ipc-deps-mcp-bundle.js";
import { secretStoreIpcDeps } from "./ipc-deps-secret-store.js";
import { chatProjectIpcDeps, workingFolderIpcDeps } from "./ipc-deps-project.js";
import { designFolderIpcDeps, designLibraryIpcDeps } from "./ipc-deps-design.js";
import { connectedProvidersFor } from "./connected-providers-wiring.js";
import { sessionIpcDeps } from "./ipc-deps-session.js";
import { sessionRemovalIpcDeps } from "./ipc-deps-session-removal.js";
import { settingsIpcDeps } from "./ipc-deps-settings.js";
import { skillIpcDeps } from "./ipc-deps-skills.js";
import {
  lookupReasoningCapability,
  modelChoicesFor,
  unavailableModelsFor
} from "./model-catalog-wiring.js";

export interface BuildIpcServerDepsExtras {
  /** Deferred provider-touching startup probe, kicked off on first client connect. */
  startProviderProbes: () => void;
  settingsUpdater: SettingsUpdater;
}

/** Which view of the runtime these deps serve; absent = the Mac window. */
export interface IpcDepsView {
  /** The conversation the view shows and the conversations it may open. */
  focus: FocusCell;
  /** A runtime's phone listener (`phone-listener.ts`): its method set. */
  companionSurface?: IpcServerDeps["companionSurface"];
}

/** The project roots a chat's files may live in, most specific first. */
function resolveChatProjectRoots(ctx: GuiRuntimeContext, chatSessionId: string): string[] {
  const roots: string[] = [chatProjectRootOfSession(ctx, chatSessionId)];
  const live = ctx.sessionHost.get(chatSessionId);
  if (live) roots.push(chatProjectRootFor(ctx, live));
  try {
    const recordRoot = loadSession(chatSessionId)?.workspaceRoot;
    if (recordRoot) roots.push(recordRoot);
  } catch (error) {
    console.warn(
      `[gui-server] chat project root for ${chatSessionId}: ${unknownErrorMessage(error)}`
    );
  }
  roots.push(ctx.workspaceRoot);
  return [...new Set(roots.map((root) => path.resolve(root)))];
}

/**
 * The folders a session's `@fs/` previews may read (`GET /api/artifacts/<id>/@fs/…`):
 * its record's root and grants, then the live state's working folder. A known
 * code session also previews its own workspace (a worktree it runs in, the
 * project root) — the route's hidden-path rule still refuses `.env`, `.git`
 * and every dot folder but `.mokun/mockups`. A chat's root is the shared chat
 * workspace, never a preview root; an unknown session id gets none.
 */
export function resolvePreviewRoots(ctx: GuiRuntimeContext, previewSessionId?: string): string[] {
  const id = previewSessionId?.trim() || ctx.sessionId;
  const roots: string[] = [];
  let record: SessionData | null = null;
  try {
    record = loadSession(id);
    if (record?.workspaceRoot) roots.push(record.workspaceRoot);
    roots.push(...sessionGrantPaths(record));
  } catch (error) {
    // Unknown or unreadable session: the preview falls back to the live state's roots.
    console.warn(`[gui-server] preview roots for ${id}: ${unknownErrorMessage(error)}`);
  }
  const live = ctx.sessionHost.get(id);
  const unsaved = ctx.unsavedSessions.peek(id);
  const folder =
    (live ? effectiveWorkingFolder(ctx, live)?.path : undefined) ?? unsaved?.workingFolder ?? null;
  if (folder) roots.push(folder);
  if (!ctx.isChatMode && (record || live || unsaved || id === ctx.sessionId)) {
    const workspaceOverride = live?.workspaceOverride ?? unsaved?.workspaceOverride ?? null;
    try {
      roots.push(getEffectiveWorkspaceRoot(ctx, { sessionId: id, workspaceOverride }));
    } catch (error) {
      noteSuppressedError("build-ipc-server-deps.resolvePreviewRoots", error, "best-effort");
    }
    roots.push(ctx.workspaceRoot);
  }
  return roots;
}

/** What happens when a client connects, and how a view enters a chat project. */
function chatEntryDeps(
  ctx: GuiRuntimeContext,
  extras: BuildIpcServerDepsExtras,
  getFull: () => IpcServerDeps,
  view: IpcDepsView
): Pick<IpcServerDeps, "onClientConnected" | "openChatProject"> {
  return {
    onClientConnected: () => {
      extras.startProviderProbes();
      // A new chat project's first message waits on its record for the
      // runtime that serves it (the project on screen).
      if (ctx.isChatMode) {
        void deliverPendingBrief({
          configDir: ctx.configDir,
          workspaceRoot: focusedProjectOf(ctx, view.focus).root,
          deps: getFull()
        });
      }
    },
    // Chat: another project is a focus change in this runtime, never a restart.
    openChatProject: (input) =>
      Promise.resolve(
        openChatProjectById(
          {
            configDir: ctx.configDir,
            doOpenChatProject: (target) => view.focus.openChatProject(target)
          },
          getFull(),
          input
        )
      )
  };
}

/**
 * Focus-level wiring: the project on screen, client connect, workspace feed and
 * the chat project roots. The live getters stay on this object — spreading it
 * would freeze them.
 */
function coreIpcDeps(
  ctx: GuiRuntimeContext,
  extras: BuildIpcServerDepsExtras,
  getFull: () => IpcServerDeps,
  view: IpcDepsView
) {
  // The project this view shows: the phone's may differ from the window's.
  const shown = () => focusedProjectOf(ctx, view.focus);
  return {
    docsyncController: ctx.docsyncController,
    selectionStore: ctx.selectionStore,
    gateway: ctx.gateway,
    memoryInjector: ctx.memoryInjector ?? null,
    // Read per call, for the project on screen: the Mokun Chat space's memory
    // opt-in flips it live.
    get memoryService() {
      return memoryEnabledFor(ctx, shown()) ? (ctx.memoryService ?? null) : null;
    },
    ...chatEntryDeps(ctx, extras, getFull, view),
    getReasoningCapability: (modelId: string) => lookupReasoningCapability(ctx, modelId),
    getAvailableModels: () => ctx.availableModels,
    getProviderCatalogStatus: () => ctx.modelDiscovery.statusRows(),
    getConnectedProviders: () => connectedProvidersFor(ctx),
    getUnavailableModels: () => unavailableModelsFor(ctx),
    getModelChoices: () => modelChoicesFor(ctx),
    getWorkspaceSummary: () =>
      view.focus.hasFocus()
        ? ctx.getWorkspaceSummary(view.focus.focused())
        : ctx.getWorkspaceSummary(),
    // One shared watcher per root (knowledge freshness rides the same feed).
    getWorkspaceFilesRevision: () => focusedFilesRevision(ctx, view.focus),
    subscribeWorkspaceFileChanges: (listener) =>
      followFocusedProjectFeed(ctx, view.focus, listener),
    ...workbenchIpcDeps(ctx, view.focus),
    notifyWorkspaceFilesChanged: (paths) => notifyProjectFilesChanged(ctx, paths),
    configDir: ctx.configDir,
    get workspaceHash() {
      return shown().hash;
    },
    buildHash: ctx.buildHash,
    ...(ctx.runtimeLifecycle ? { runtimeLifecycle: ctx.runtimeLifecycle } : {}),
    // The slash palette lists the skills of the project on screen.
    get skillService() {
      return (view.focus.hasFocus() ? view.focus.focused().skillService : ctx.skillService) ?? null;
    },
    ...(view.companionSurface ? { companionSurface: view.companionSurface } : {}),
    // Chat files (listing, bytes, canvas, promote): the session's own project
    // first — the active session's attribution, else its record — then this
    // process's root (the shared Chat Workspace).
    ...(ctx.isChatMode
      ? {
          resolveChatProjectRoots: (chatSessionId: string) =>
            resolveChatProjectRoots(ctx, chatSessionId)
        }
      : {}),
    getPreviewRoots: (previewSessionId?: string) =>
      resolvePreviewRoots(ctx, previewSessionId?.trim() || view.focus.sessionId()),
    attachments: ctx.attachments,
    ...(ctx.speech ? { speech: ctx.speech } : {}),
    // A named project rebuilds alone; without one every served project does.
    refreshWorkspaceSummary: async (workspaceRoot?: string) => {
      await ctx.refreshWorkspaceSummary(namedProjectRoot(ctx, workspaceRoot));
      return ctx.getWorkspaceSummary();
    },
    getProjectKnowledgeIndex: () => ctx.projectKnowledgeIndex,
    projectMemoryFor: (root: string) => namedProjectMemory(ctx, root)
  } satisfies Partial<IpcServerDeps>;
}

type Intersect<Parts extends object[]> = Parts extends [
  infer Head extends object,
  ...infer Rest extends object[]
]
  ? Head & Intersect<Rest>
  : unknown;

/**
 * Merges parts like a spread (later parts win) but copies descriptors so live
 * getters survive; the intersection type keeps the completeness check against
 * `IpcServerDeps` at the call site.
 */
function mergeDepParts<Parts extends object[]>(...parts: Parts): Intersect<Parts> {
  const merged = {};
  for (const part of parts) {
    Object.defineProperties(merged, Object.getOwnPropertyDescriptors(part));
  }
  return merged as Intersect<Parts>;
}

export function buildIpcServerDeps(
  ctx: GuiRuntimeContext,
  extras: BuildIpcServerDepsExtras,
  view: IpcDepsView = { focus: hostFocusCell(ctx) }
): IpcServerDeps {
  // Single shared instance so the identity-stable memo survives every snapshot.
  const turnFidelity = new TurnFidelityPlane();
  const full: IpcServerDeps = mergeDepParts(
    coreIpcDeps(ctx, extras, () => full, view),
    settingsIpcDeps(ctx, extras.settingsUpdater),
    sessionIpcDeps(ctx, turnFidelity, view.focus),
    chatProjectIpcDeps(ctx),
    designFolderIpcDeps(ctx),
    designLibraryIpcDeps(ctx),
    workingFolderIpcDeps(ctx, view.focus),
    sessionRemovalIpcDeps(ctx, view.focus),
    skillIpcDeps(ctx),
    mcpIpcDeps(ctx),
    mcpBundleIpcDeps(ctx),
    secretStoreIpcDeps(ctx),
    inspectorIpcDeps(ctx),
    { agents: createAgentsHost(ctx) },
    focusedSessionIpcDeps(ctx, view.focus)
  );
  return full;
}
