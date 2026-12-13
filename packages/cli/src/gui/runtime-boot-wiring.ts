import { WebSearch, initializeSymbolIndex, refreshWorkspaceSummaryFn } from "@mokun/runtime";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { applyProjectToLiveScopes, chatScopeSummary } from "./project-context.js";
import { syncKnowledgeIndex } from "./project-knowledge-wiring.js";

/** The web search the settings describe, rebuilt from them on every use. */
export function wireWebSearch(ctx: GuiRuntimeContext): void {
  ctx.webSearchOptionsFromSettings = () => ({
    workspaceRoot: ctx.workspaceRoot,
    ...(ctx.settings.exaEnabled ? { exaEnabled: true } : {}),
    ...(ctx.settings.exaApiKey ? { exaApiKey: ctx.settings.exaApiKey } : {}),
    ...(ctx.settings.searchBackend ? { backend: ctx.settings.searchBackend } : {}),
    ...(ctx.settings.braveApiKey ? { braveApiKey: ctx.settings.braveApiKey } : {}),
    ...(ctx.settings.searxngBaseUrl ? { searxngBaseUrl: ctx.settings.searxngBaseUrl } : {}),
    ...(ctx.settings.donsetchSearch ? { donsetchSearch: true } : {})
  });
  ctx.webSearchInstance = new WebSearch(ctx.webSearchOptionsFromSettings());
}

/** Model list and workspace summary a client reads before the boot scan lands, and what a rebuilt project reaches. */
export function wireWorkspaceSummaryState(ctx: GuiRuntimeContext, defaultModel: string): void {
  ctx.availableModels = [defaultModel].filter((id) => id.length > 0);
  // Empty until the boot scan lands — clients render this field, so no
  // placeholder prose that would read as workspace content.
  ctx.workspaceSummary = "";
  // A chat's summary is its own project's (head rendered per session, tail
  // cached per project); every submit awaits that project's build first.
  ctx.getWorkspaceSummary = (scope = ctx.sessionHost.focused) =>
    chatScopeSummary(ctx, scope) ?? ctx.workspaceSummary;
  // A rebuilt project reaches its live chats (skills, memory scope) and the
  // shared knowledge index (its sources).
  ctx.projects.onRebuilt((project) => {
    applyProjectToLiveScopes(ctx, project);
    // A project served for the first time may be the first that wants the index.
    if (ctx.isChatMode) {
      void syncKnowledgeIndex(ctx).catch((error: unknown) => ctx.reportError("knowledge", error));
    }
    ctx.projectKnowledgeFreshness?.sourcesChanged();
    // Clients read the summary live; a broadcast tells them it changed.
    ctx.ipcServer?.broadcastState();
  });
}

/** How a summary rebuild reaches the clients. */
export function wireWorkspaceSummaryRefresh(ctx: GuiRuntimeContext): void {
  const rebuildWorkspaceSummary = async (root?: string): Promise<void> => {
    // Chat: the project contexts (per root, applied to their chats on rebuild).
    if (ctx.isChatMode) return ctx.projects.refresh(root);
    ctx.workspaceSummary = await refreshWorkspaceSummaryFn(ctx.workspaceRoot);
    ctx.memoryInjector?.setWorkspaceHashes([ctx.workspaceHash]);
    ctx.memoryInjector?.setWorkspaceLabels({});
  };
  // Every rebuild reaches the clients: IPC reads the summary live, but only a
  // broadcast tells them it changed (boot scan, project-manifest edits).
  // The boot scan resumes after `ctx.ipcServer` is assigned below.
  ctx.refreshWorkspaceSummary = async (root?: string): Promise<void> => {
    await rebuildWorkspaceSummary(root);
    ctx.ipcServer.broadcastState();
  };
}

/** The delimiter the TOON encoding uses, read live from the settings. */
export function toonDelimiterChar(ctx: GuiRuntimeContext): () => string {
  return (): string => {
    switch (ctx.settings.toonDelimiter ?? "comma") {
      case "tab":
        return "\t";
      case "pipe":
        return "|";
      default:
        return ",";
    }
  };
}

/** Starts the boot scan and opens the gate generation waits on before tools see roots and summary. */
export function startWorkspaceBoundary(ctx: GuiRuntimeContext): void {
  // Defer workspace summary — scanning large trees blocks the ready line and
  // causes the Swift GUI to time out on cold starts (especially first launch
  // from a bundled .app where module loading is already slow).
  // Distinguish runtime-ready (IPC up) from task-safe-ready (boundary snapshot):
  // generation awaits workspaceBoundaryReady before tools see roots/summary.
  let workspaceBoundarySettled = false;
  let resolveWorkspaceBoundary!: () => void;
  const workspaceBoundaryReady = new Promise<void>((resolve) => {
    resolveWorkspaceBoundary = () => {
      workspaceBoundarySettled = true;
      resolve();
    };
  });
  ctx.ensureWorkspaceBoundaryReady = async (): Promise<void> => {
    if (workspaceBoundarySettled) return;
    await workspaceBoundaryReady;
  };
  // Chat: the process root's context is already building (`ProjectContexts`).
  void (ctx.isChatMode ? ctx.projects.ready(ctx.workspaceRoot) : ctx.refreshWorkspaceSummary())
    .catch((err) => {
      console.error("[gui-server] workspace summary refresh failed:", err);
    })
    .finally(() => {
      resolveWorkspaceBoundary();
    });
  if (!ctx.isChatMode) {
    void initializeSymbolIndex(ctx.workspaceRoot).catch((err) => {
      console.error("[gui-server] symbol index init failed:", err);
    });
  }
}
