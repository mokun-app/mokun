// ── Builtin tool executor binding ────────────────────────────────────────
// The closure a session's `AgentController` calls for every builtin tool:
// threads memory, skills, checkpoints, documents, web search, native
// image generation and user-input parking into `executeBuiltinTool`. Bound to
// ONE `SessionScope`: every session fact comes from the scope, never from
// `ctx`'s focused-session view. Controller callbacks resolve `scope.controller`
// lazily — the controller is constructed after this closure.
import { existsSync } from "node:fs";
import path from "node:path";
import { browserPanesOf } from "./chrome-browser-pane.js";

import {
  buildWorkspaceGrants,
  chatDeliverableScope,
  chatProjectLibraryRoot,
  ensureChatSessionRoot,
  createResearchPlanner,
  createWebContentDigester,
  executeBuiltinTool,
  formatToon,
  getLocalEmbeddingProvider,
  isSemanticMemoryEnabled,
  allowedPathEntriesForProject,
  loadAllowedPathEntries,
  padToonRows,
  parkUserInputAsk,
  prepareShellSandboxForWorkspace,
  PROJECT_DESIGN_SYSTEM_DIR,
  PROJECT_DESIGN_SYSTEM_FILE,
  type AgentState,
  type ProviderToolCall,
  type SearchCallOptions,
  type WorkspaceGrant,
  webFetchErrorPage,
  pageFavicon
} from "@mokun/runtime";

import { runReadFolders } from "./agent-runs/agent-run-read-folders.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import type { SessionScope } from "./session-scope.js";
import { researchSearchSourcesFor } from "./research-search-wiring.js";
import { sessionMessagingHost } from "./session-messaging-wiring.js";
import {
  projectInContextFiles,
  projectKnowledgeSources,
  projectReadOnlyRoots
} from "./knowledge-roots.js";
import {
  managedProjectRootOf,
  memoryEnabledFor,
  effectiveWorkingFolder,
  projectMemoryHashes,
  projectOf,
  projectRootOf
} from "./project-context.js";
import { memoryOfferFor } from "./memory-offer.js";
import { knowledgeIndexOf } from "./scoped-knowledge-index.js";
import { synthesizedSkillInstaller } from "./skill-install-wiring.js";
import { attachToolImage } from "./attachment-wiring.js";
import { appStatusFor } from "./app-status-wiring.js";
import { applyEffectiveShellSandbox } from "./shell-sandbox-wiring.js";
import {
  chatProjectRootFor,
  getEffectiveWorkspaceRoot,
  getSessionRepoRoot
} from "./session-worktree-wiring.js";
import {
  mainEndpointUrlOf,
  mainGatewayOf,
  resolveGuiServingClass,
  resolveLiveModelProfile
} from "./wire-agent-controller-serving.js";

export type PendingUserInput = NonNullable<AgentState["pendingUserInput"]>;

/** web_fetch's live engine setting, and the local embedder that ranks a page's passages unless semantic embeddings are off. */
/**
 * This chat's project memory. The Mokun Chat space's opt-in flips it live; the
 * tools stay on the surface, and a save while it is off offers the opt-in once.
 */
function memoryToolDeps(
  ctx: GuiRuntimeContext,
  scope: SessionScope,
  project: ReturnType<typeof projectOf>
) {
  return {
    ...(ctx.memoryService ? { memoryService: ctx.memoryService } : {}),
    memoryAvailable: () => memoryEnabledFor(ctx, projectOf(ctx, scope)),
    offerMemory: memoryOfferFor(ctx, scope, (request) => parkUserInputAsk(scope.store, request)),
    workspaceHash: project.hash,
    memoryWorkspaceHashes: projectMemoryHashes(project)
  };
}

/** `search_mcp_tools` / `call_mcp_tool` / `run_mcp_script`, answered by the chat's controller at call time. */
function mcpCapabilityDeps(scope: SessionScope) {
  return {
    searchMcpTools: (args: Record<string, unknown>) => scope.controller.searchMcpTools(args),
    callMcpTool: (args: Record<string, unknown>) => scope.controller.callMcpTool(args),
    runMcpScript: (args: Record<string, unknown>) => scope.controller.runMcpScript(args)
  };
}

function webFetchDeps(ctx: GuiRuntimeContext) {
  return {
    getWebFetchEngine: () => ctx.settings.webFetchEngine,
    ...(isSemanticMemoryEnabled(ctx.settings.semanticMemoryEnabled)
      ? { passageEmbedder: getLocalEmbeddingProvider() }
      : {})
  };
}

/**
 * Project-level `uploads/<chat>/` folders this chat's attachments live in —
 * uploads made before they moved into `chats/<sessionId>/uploads/`. The
 * transcript names them by absolute path; reading them needs a read grant.
 */
function legacyUploadRoots(ctx: GuiRuntimeContext, scope: SessionScope): string[] {
  const legacyUploads =
    path.join(path.resolve(chatProjectRootFor(ctx, scope)), "uploads") + path.sep;
  const roots = new Set<string>();
  for (const message of scope.store.getState().messages) {
    const paths = [
      ...(message.attachmentPaths ?? []),
      ...(message.documentAttachments ?? []).flatMap((doc) =>
        doc?.originalPath ? [doc.originalPath] : []
      )
    ];
    for (const stored of paths) {
      const dir = path.dirname(path.resolve(stored));
      if ((dir + path.sep).startsWith(legacyUploads)) roots.add(dir);
    }
  }
  return [...roots];
}

/** The project library is a write grant once something was promoted into it. */
function projectLibraryGrant(
  ctx: GuiRuntimeContext,
  scope: SessionScope
): { projectLibrary?: string } {
  const library = chatProjectLibraryRoot(chatProjectRootFor(ctx, scope));
  return existsSync(library) ? { projectLibrary: library } : {};
}

/**
 * An imported design system's files (fonts, stylesheets, images) and its
 * `DESIGN.md` are readable from every chat of the project; the
 * `mokun/design-system` notice names them (a long DESIGN.md is cut there and
 * read in full from this path).
 */
function projectDesignSystemRoots(ctx: GuiRuntimeContext, scope: SessionScope): string[] {
  const projectRoot = chatProjectRootFor(ctx, scope);
  return [PROJECT_DESIGN_SYSTEM_DIR, PROJECT_DESIGN_SYSTEM_FILE]
    .map((name) => path.join(projectRoot, name))
    .filter((target) => existsSync(target));
}

/**
 * The session's one grant list (working folder + project library = write,
 * user-remembered "always allow" folders = write, project context + this
 * chat's earlier uploads + an imported design system = read). Tools resolve
 * their roots from it; answer file links resolve through the same list.
 */
export function sessionWorkspaceGrants(
  ctx: GuiRuntimeContext,
  scope: SessionScope
): WorkspaceGrant[] {
  // The folders answered "always allow" in this chat's project (and the older
  // answers that were never tied to one), like the engine's path rules
  // (`PermissionPolicyEngine.forProject`). Scoped by the access the question
  // covered — a read remember must never become write consent.
  const remembered = allowedPathEntriesForProject(
    loadAllowedPathEntries(ctx.configDir),
    projectRootOf(ctx, scope)
  );
  return buildWorkspaceGrants({
    workingFolder: effectiveWorkingFolder(ctx, scope)?.path ?? null,
    ...(ctx.isChatMode ? projectLibraryGrant(ctx, scope) : {}),
    allowedWriteRoots: remembered
      .filter((entry) => entry.access === "write")
      .map((entry) => entry.pathPrefix),
    inContextFiles: projectInContextFiles(projectOf(ctx, scope)),
    readOnlyRoots: [
      ...remembered.filter((entry) => entry.access === "read").map((entry) => entry.pathPrefix),
      // This chat's project only — a runtime serves chats of several projects.
      ...projectReadOnlyRoots(projectOf(ctx, scope)),
      ...(ctx.isChatMode ? legacyUploadRoots(ctx, scope) : []),
      // The folder a folder-triggered run was started for.
      ...runReadFolders(ctx, scope.sessionId),
      ...(ctx.isChatMode ? projectDesignSystemRoots(ctx, scope) : [])
    ]
  });
}

type BuiltinDeps = Parameters<typeof executeBuiltinTool>[0];

/** What `read_skill_file` may read, and the design medium entry that opens skills for it (chat only). */
function skillReadDeps(
  ctx: GuiRuntimeContext,
  scope: SessionScope
): Pick<BuiltinDeps, "getActiveSkillPaths" | "getReadableSkillPaths" | "designMediumEntry"> {
  return {
    getActiveSkillPaths: () => scope.skillService.getActiveSkillPaths(),
    getReadableSkillPaths: () => scope.skillService.getReadableSkillPaths(),
    ...(ctx.isChatMode
      ? {
          designMediumEntry: {
            enabled: () => ctx.settings.designEverywhere === true,
            openSkill: (skillId: string) => scope.skillService.openSkill(skillId),
            servingClass: () => resolveGuiServingClass(ctx, scope.store)
          }
        }
      : {})
  };
}

/** Paths attached to the CURRENT turn (the last user message); an earlier turn's attachment is never reused. */
function latestUserAttachmentDeps(
  store: SessionScope["store"]
): Pick<
  BuiltinDeps,
  "getLatestAttachmentImagePath" | "getAttachmentDocumentPaths" | "getLatestAttachmentDocumentPath"
> {
  return {
    // Path of the image attached to the CURRENT turn (the last user message).
    // Restricted to that message so "transform this image" never grabs a stale
    // attachment from an earlier turn. Attachments carry image paths only.
    getLatestAttachmentImagePath: () => {
      const messages = store.getState().messages;
      for (let i = messages.length - 1; i >= 0; i--) {
        const message = messages[i];
        if (message?.role !== "user") continue;
        const paths = message.attachmentPaths;
        return paths && paths.length > 0 ? (paths[paths.length - 1] ?? null) : null;
      }
      return null;
    },
    getAttachmentDocumentPaths: () => {
      const messages = store.getState().messages;
      for (let i = messages.length - 1; i >= 0; i--) {
        const message = messages[i];
        if (message?.role !== "user") continue;
        return (
          message.documentAttachments
            ?.map((document) => document?.originalPath)
            .filter((value): value is string => Boolean(value)) ?? []
        );
      }
      return [];
    },
    getLatestAttachmentDocumentPath: () => {
      const messages = store.getState().messages;
      for (let i = messages.length - 1; i >= 0; i--) {
        const message = messages[i];
        if (message?.role !== "user") continue;
        const docs = message.documentAttachments;
        if (!docs?.length) return null;
        for (let j = docs.length - 1; j >= 0; j--) {
          const p = docs[j]?.originalPath;
          if (p) return p;
        }
        return null;
      }
      return null;
    }
  };
}

/**
 * Deps of the web digester and research planner: append-turns on the live conversation (the
 * controller is assigned to the scope after this is built, hence the lazy surface); the serving
 * class decides whether a structured reply decodes under a grammar.
 */
function warmSideCallDeps(
  ctx: GuiRuntimeContext,
  scope: SessionScope,
  mainGateway: ReturnType<typeof mainGatewayOf>
) {
  return {
    gateway: mainGateway,
    getModelId: () => scope.store.getState().activeModel,
    getWarmSurface: () => Promise.resolve(scope.controller?.getWarmTurnSurface()),
    getServingClass: () => resolveGuiServingClass(ctx, scope.store)
  };
}

/** An incognito chat's searches stay in memory (`SearchCallOptions.incognito`). */
function searchFor(
  ctx: GuiRuntimeContext,
  scope: SessionScope,
  query: string,
  options: SearchCallOptions | undefined
): ReturnType<GuiRuntimeContext["webSearchInstance"]["search"]> {
  return ctx.webSearchInstance.search(
    query,
    scope.incognito ? { ...options, incognito: true } : options
  );
}

/** Bound builtin executor — typed to the same ProviderToolCall surface as AgentController. */
export function createBoundExecuteBuiltinTool(
  ctx: GuiRuntimeContext,
  scope: SessionScope
): (toolCall: ProviderToolCall) => Promise<string> {
  // Side calls (web digest, research planner, stack infer) are append-turns on
  // the live conversation: they must run where the session's model runs.
  const mainGateway = mainGatewayOf(ctx, scope.store);
  const { sessionId, store } = scope;
  const warmSideCalls = warmSideCallDeps(ctx, scope, mainGateway);
  return async (toolCall: ProviderToolCall): Promise<string> => {
    applyEffectiveShellSandbox(ctx, mainEndpointUrlOf(ctx, store, mainGateway));
    // Chat: the session folder is the workspace; it exists once the chat works.
    if (ctx.isChatMode) ensureChatSessionRoot(chatProjectRootFor(ctx, scope), sessionId);
    const workspaceRoot = getEffectiveWorkspaceRoot(ctx, scope);
    const project = projectOf(ctx, scope);
    const grants = sessionWorkspaceGrants(ctx, scope);
    const knowledgeIndex = knowledgeIndexOf(ctx, scope);
    // Spawn sites are sync: ready the OS sandbox before any tool can spawn.
    await prepareShellSandboxForWorkspace(workspaceRoot);
    return executeBuiltinTool(
      {
        workspaceRoot,
        sandboxWidening: scope.shellGrants,
        preferredEditFormat: resolveLiveModelProfile(ctx, store, store.getState().activeModel)
          .preferredEditFormat,
        enableMcpServerForTask: (server, reason) =>
          scope.controller.enableMcpServerForTask(server, reason),
        mcpCapabilities: mcpCapabilityDeps(scope),
        researchSearchSources: () => researchSearchSourcesFor(ctx, scope),
        webSearch: {
          search: async (query: string, searchOptions?: SearchCallOptions) => {
            const result = await searchFor(ctx, scope, query, searchOptions);
            if (!result.success || !result.results) return JSON.stringify(result);
            // TOON's tabular form cuts the token cost of uniform result
            // arrays roughly in half versus JSON in the model context. Optional
            // fields (date, image/thumbnail URLs) are padded so a partly filled
            // column never demotes the list from the tabular form.
            if ((ctx.settings.toonOutput ?? "off") === "on") {
              return formatToon(padToonRows(result.results), ctx.toonDelimiterChar());
            }
            return JSON.stringify(result.results);
          },
          fetchUrl: async (url: string) => {
            const result = await ctx.webSearchInstance.fetchUrl(url);
            if (!result.success) {
              return webFetchErrorPage(
                result.requestedUrl,
                result.error ?? "fetch failed",
                result.finalUrl
              );
            }
            return {
              content: result.content || "",
              requestedUrl: result.requestedUrl,
              finalUrl: result.finalUrl,
              redirected: result.redirected,
              ...(result.icons ? { icons: result.icons } : {})
            };
          },
          favicon: pageFavicon
        },
        summarizeWebContent: createWebContentDigester(warmSideCalls),
        ...webFetchDeps(ctx),
        runResearchPlanner: createResearchPlanner(warmSideCalls),
        requestUserInput: async (request) => parkUserInputAsk(scope.store, request),
        getRunGoalState: () => scope.controller?.getRunGoalState() ?? null,
        commitRunGoal: (goal, meta) => scope.controller?.commitRunGoal(goal, meta),
        ...latestUserAttachmentDeps(store),
        ...memoryToolDeps(ctx, scope, project),
        sessionId,
        ...(scope.incognito ? { incognito: true } : {}),
        sessionWriteScope: {
          repoRoot: getSessionRepoRoot(ctx, scope),
          onConflictWarning: (warning) => scope.controller?.noteCrossSessionWriteWarning(warning)
        },
        sessionMessaging: sessionMessagingHost(ctx, scope),
        analysisKernels: scope.analysisKernels,
        ...browserPanesOf(scope),
        // The terminal panel runs in the process root; a worktree chat's tools do not.
        userTerminalRoots: () => [ctx.workspaceRoot],
        attachImageFromPath: (sessionId, sourcePath) => attachToolImage(ctx, sessionId, sourcePath),
        keepToolImage: (sessionId, sourcePath) =>
          ctx.attachments.retainToolImage(sessionId, sourcePath),
        chatDeliverableScope: ctx.isChatMode ? chatDeliverableScope(sessionId) : null,
        // One grant list; every tool consumer resolves its roots from it.
        grants,
        skillOwnsOutput: scope.skillService.getActiveSkillOutputPolicy().suppressArtifactTools,
        ...(knowledgeIndex ? { projectKnowledgeIndex: knowledgeIndex } : {}),
        projectKnowledgeSources: projectKnowledgeSources(project),
        noteDocumentsTouched: (paths) => ctx.projectKnowledgeFreshness?.prioritize(paths),
        checkpointManager: scope.checkpointManager,
        codeRepairSession: scope.codeRepairSession,
        getLatestUserMessage: () => {
          const messages = store.getState().messages;
          for (let i = messages.length - 1; i >= 0; i--) {
            const message = messages[i];
            if (message?.role === "user" && typeof message.text === "string") {
              return message.text;
            }
          }
          return undefined;
        },
        getWarmTurnSurface: () => scope.controller?.getWarmTurnSurface(),
        getScanSession: () => scope.controller?.getScanSession(),
        noteSessionFileWriteBaseline: (relPath, preWriteContent) =>
          scope.controller?.noteSessionFileWriteBaseline(relPath, preWriteContent),
        // Agent-managed project container: after the agent edits the project
        // manifest (instructions/documents), rebuild the chat workspace
        // summary so the change is live on the very next turn.
        refreshChatWorkspaceContext: async () => {
          await ctx.refreshWorkspaceSummary(project.root);
        },
        installSynthesizedSkill: synthesizedSkillInstaller(ctx, managedProjectRootOf(ctx, scope)),
        ...skillReadDeps(ctx, scope),
        noteSkillFileRead: (relativePath) => scope.skillService.noteSkillFileRead(relativePath),
        noteDeliverableWrite: (logicalPath) => scope.skillService.noteDeliverableWrite(logicalPath),
        readAppStatus: () => appStatusFor(ctx, scope),
        loadSkill: async (skillIdOrName) => {
          const result = scope.skillService.loadSkill(skillIdOrName);
          if (!result.success) return result;
          // Hook consent first: the body's hooks notice states what will run.
          await scope.controller?.prepareSkillHooks();
          const snapshots = scope.skillService.getActiveSkillSnapshots();
          store.setState((prev) => ({
            ...prev,
            activeSkills: snapshots.length > 0 ? snapshots : undefined
          }));
          const body = result.skillId ? scope.skillService.renderBody(result.skillId) : null;
          return body ? { ...result, body: body.text } : result;
        },
        // Resolved lazily at call time — docsyncController initializes after
        // this closure is defined, and the service may be toggled off.
        ...(ctx.docsyncController.service
          ? {
              docsyncService: {
                search: ctx.docsyncController.service.search.bind(ctx.docsyncController.service)
              }
            }
          : {})
      },
      toolCall
    );
  };
}
