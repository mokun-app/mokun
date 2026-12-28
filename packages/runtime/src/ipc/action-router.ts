import { assertIpcMethodAuthorized, type IpcClientAuthTier } from "./method-risk-map.js";
import { projectIpcResultForTier } from "./companion-projection.js";
import { redactRefusalForCompanion } from "./companion-error-text.js";
import {
  assertCompanionRememberAllowed,
  translateCompanionAllow,
  translateCompanionResolvePermission
} from "./companion-remember.js";
import {
  companionPathScope,
  scrubCompanionResult,
  type CompanionPathScope
} from "./companion-path-scrub.js";
import { handleWorkbenchAction } from "./processors/workbench-processor.js";
import type { IpcServerDeps } from "./ipc-server-deps.js";
import { assertIpcMethodParams, normalizeIpcParams, type IpcActionResult } from "./protocol.js";
import { IpcRequestError } from "./ipc-request-error.js";
import { acquireActionDeps } from "./action-deps.js";
import { isRecord } from "../utils/unknown-record.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import { throwIfIpcActionAborted } from "./ipc-action-deadline.js";
import { handleAgentsAction } from "./processors/agents-processor.js";
import { handleAttachmentAction } from "./processors/attachment-processor.js";
import { handleBackupAction } from "./processors/backup-processor.js";
import { handleCanvasAction } from "./processors/canvas-processor.js";
import { handleChatFilesAction } from "./processors/chat-files-processor.js";
import { projectFileProcessors } from "./processors/project-file-processors.js";
import { handleGlobalSearchAction } from "./processors/global-search-processor.js";
import { handleDesignPageHistoryAction } from "./processors/design-page-history.js";
import { handleDesignRequestAction } from "./processors/design-request-processor.js";
import { handleGenerationAction } from "./processors/generation-processor.js";
import { importProcessor } from "./processors/import-processor.js";
import { handleInteractionAction } from "./processors/interaction-processor.js";
import { handleLspAction } from "./processors/lsp-processor.js";
import { handleMcpAction } from "./processors/mcp-processor.js";
import { handleMemoryAction } from "./processors/memory-processor.js";
import { localModelProcessor } from "./processors/local-model-processor.js";
import { handleProviderAction } from "./processors/provider-processor.js";
import { handleSessionAction } from "./processors/session-processor.js";
import { handleDesignProjectAction } from "./processors/design-project-processor.js";
import { handleSettingsAction } from "./processors/settings-processor.js";
import { handleSkillAction } from "./processors/skill-processor.js";
import { speechProcessor } from "./processors/speech-processor.js";
import { runtimeProcessor } from "./processors/runtime-processor.js";
import { handleWorkspaceInspectorAction } from "./processors/workspace-inspector-processor.js";

export interface IpcActionRouterContext {
  deps: IpcServerDeps;
  /** Companion clients are restricted from high-risk IPC methods. */
  clientAuthTier?: IpcClientAuthTier;
  broadcastState: () => void;
  broadcastSessionListUpdated: () => void;
  resolveMemoryWorkspaceHash: (value?: string) => string;
}

export interface IpcActionProcessor {
  name: string;
  /** `signal`: the caller gave up (disconnect / deadline) — check before mutating. */
  handle(method: string, params: unknown, signal?: AbortSignal): Promise<IpcActionResult>;
}

export interface IpcActionRouter {
  /**
   * `sessionId`: the envelope's conversation (default: the focused one).
   * `signal`: fires when the caller gave up — an aborted action never starts.
   */
  execute(
    method: string,
    params: unknown,
    sessionId?: string,
    signal?: AbortSignal
  ): Promise<unknown>;
}

/** The folders a companion read of `params.id` (else the envelope's chat, else the focused one) is scrubbed against. */
function companionScopeOf(
  deps: Pick<IpcServerDeps, "companionPathRoots">,
  params: unknown,
  sessionId: string | undefined
): CompanionPathScope {
  const named = isRecord(params) && typeof params.id === "string" ? params.id : sessionId;
  const known = deps.companionPathRoots?.(named?.trim() || undefined);
  return companionPathScope(known?.roots ?? [], known?.home);
}

/** A phone's answer to an ask, in the values the runtime parked it with; any other call as it came. */
function companionAnswer(
  deps: IpcServerDeps,
  method: string,
  params: unknown,
  sessionId: string | undefined
): unknown {
  if (method === "addAllowedCommands") return translateCompanionAllow(deps, params);
  if (method !== "resolvePermission") return params;
  return translateCompanionResolvePermission(
    deps,
    companionScopeOf(deps, params, sessionId),
    params
  );
}

export function createIpcActionRouter(
  context: IpcActionRouterContext,
  processors: IpcActionProcessor[] = createIpcActionProcessors(context)
): IpcActionRouter {
  return {
    async execute(
      method: string,
      params: unknown,
      sessionId?: string,
      signal?: AbortSignal
    ): Promise<unknown> {
      const tier = context.clientAuthTier ?? "local";
      assertIpcMethodAuthorized(method, tier, params, context.deps?.companionSurface);
      try {
        assertIpcMethodParams(method, params);
      } catch (error) {
        throw new IpcRequestError(400, unknownErrorMessage(error));
      }
      const { deps, release } = acquireActionDeps(context.deps, method, sessionId);
      try {
        const routed =
          deps === context.deps ? processors : createIpcActionProcessors({ ...context, deps });
        throwIfIpcActionAborted(signal, method);
        if (tier === "companion") assertCompanionRememberAllowed(deps, method, params);
        const normalized = normalizeIpcParams(
          method,
          tier === "companion" ? companionAnswer(deps, method, params, sessionId) : params
        );
        for (const processor of routed) {
          const action = await processor.handle(method, normalized, signal);
          if (action.handled) {
            const projected = projectIpcResultForTier(
              method,
              tier,
              action.result,
              isRecord(params) ? params.locale : undefined
            );
            return tier === "local"
              ? projected
              : redactRefusalForCompanion(
                  scrubCompanionResult(method, projected, companionScopeOf(deps, params, sessionId))
                );
          }
        }
        throw new IpcRequestError(404, `Unknown action: ${method}`, "unknown_action");
      } finally {
        release();
      }
    }
  };
}

/** Conversations and design projects. */
function sessionProcessors(context: IpcActionRouterContext): IpcActionProcessor[] {
  return [
    {
      name: "session",
      handle: (method, params) =>
        handleSessionAction(
          {
            deps: context.deps,
            broadcastSessionListUpdated: context.broadcastSessionListUpdated,
            broadcastState: context.broadcastState
          },
          method,
          params
        )
    },
    {
      name: "design-project",
      handle: (method, params) =>
        handleDesignProjectAction(
          {
            deps: context.deps,
            broadcastSessionListUpdated: context.broadcastSessionListUpdated
          },
          method,
          params
        )
    }
  ];
}

/** Skills, MCP, memory, settings, providers, local models and backup. */
function configurationProcessors(context: IpcActionRouterContext): IpcActionProcessor[] {
  return [
    {
      name: "skill",
      handle: (method, params) => handleSkillAction({ deps: context.deps }, method, params)
    },
    {
      name: "mcp",
      handle: (method, params) => handleMcpAction({ deps: context.deps }, method, params)
    },
    {
      name: "memory",
      handle: (method, params) =>
        handleMemoryAction(
          {
            deps: context.deps,
            resolveMemoryWorkspaceHash: context.resolveMemoryWorkspaceHash,
            broadcastState: context.broadcastState
          },
          method,
          params
        )
    },
    {
      name: "settings",
      handle: (method, params) => handleSettingsAction(context, method, params)
    },
    {
      name: "provider",
      handle: (method, params) => handleProviderAction({ deps: context.deps }, method, params)
    },
    localModelProcessor(context),
    {
      name: "backup",
      handle: (method, params) => handleBackupAction({ deps: context.deps }, method, params)
    }
  ];
}

/** The working folder and what runs in it, up to a chat's attachments. */
function workspaceProcessors(context: IpcActionRouterContext): IpcActionProcessor[] {
  return [
    {
      name: "lsp",
      handle: (method, params) => handleLspAction({ deps: context.deps }, method, params)
    },
    {
      name: "workspaceInspector",
      handle: (method, params, signal) =>
        handleWorkspaceInspectorAction(context, method, params, signal)
    },
    {
      name: "generation",
      handle: (method, params, signal) =>
        handleGenerationAction(
          {
            deps: context.deps,
            broadcastState: context.broadcastState,
            ...(signal ? { signal } : {})
          },
          method,
          params
        )
    },
    {
      name: "workbench",
      handle: (method, params, signal) =>
        handleWorkbenchAction(
          {
            deps: context.deps,
            broadcastState: context.broadcastState,
            remote: context.clientAuthTier === "companion",
            ...(signal ? { signal } : {})
          },
          method,
          params
        )
    },
    {
      name: "attachment",
      handle: (method, params) => handleAttachmentAction({ deps: context.deps }, method, params)
    }
  ];
}

/** Canvas, Design, and the files of a chat or project. */
function canvasProcessors(context: IpcActionRouterContext): IpcActionProcessor[] {
  return [
    {
      name: "canvas",
      handle: (method, params) => handleCanvasAction({ deps: context.deps }, method, params)
    },
    {
      name: "design-request",
      handle: (method, params, signal) =>
        handleDesignRequestAction(
          { deps: context.deps, ...(signal ? { signal } : {}) },
          method,
          params
        )
    },
    {
      name: "design-page-history",
      handle: (method, params) =>
        handleDesignPageHistoryAction({ deps: context.deps }, method, params)
    },
    {
      name: "chat-files",
      handle: (method, params) => handleChatFilesAction({ deps: context.deps }, method, params)
    },
    ...projectFileProcessors(context)
  ];
}

/** Search, asks, speech, import and scheduled agents. */
function appProcessors(context: IpcActionRouterContext): IpcActionProcessor[] {
  return [
    {
      name: "global-search",
      handle: (method, params) => handleGlobalSearchAction({ deps: context.deps }, method, params)
    },
    {
      name: "interaction",
      handle: (method, params) => handleInteractionAction({ deps: context.deps }, method, params)
    },
    speechProcessor(context),
    importProcessor(context),
    runtimeProcessor(context.deps),
    {
      name: "agents",
      handle: (method, params) =>
        handleAgentsAction(
          {
            deps: context.deps,
            ...(context.clientAuthTier ? { clientAuthTier: context.clientAuthTier } : {})
          },
          method,
          params
        )
    }
  ];
}

/** First processor that handles a method wins: the order here is the dispatch order. */
export function createIpcActionProcessors(context: IpcActionRouterContext): IpcActionProcessor[] {
  return [
    ...sessionProcessors(context),
    ...configurationProcessors(context),
    ...workspaceProcessors(context),
    ...canvasProcessors(context),
    ...appProcessors(context)
  ];
}
