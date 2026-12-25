import { assertIpcMethodAuthorized, type IpcClientAuthTier } from "./method-risk-map.js";
import { projectIpcResultForTier } from "./companion-projection.js";
import {
  assertCompanionRememberAllowed,
  translateCompanionResolvePermission
} from "./companion-remember.js";
import {
  companionPathScope,
  scrubCompanionResult,
  type CompanionPathScope
} from "./companion-path-scrub.js";
import { handleWorkbenchAction } from "./processors/workbench-processor.js";
import type { IpcServerDeps } from "./ipc-server-deps.js";
import {
  assertIpcMethodParams,
  normalizeIpcParams,
  IPC_CANVAS_METHODS,
  IPC_DESIGN_HISTORY_METHODS,
  IPC_DESIGN_REQUEST_METHODS,
  IPC_SESSION_SCOPED_METHODS,
  type IpcActionResult
} from "./protocol.js";
import { IpcRequestError } from "./ipc-request-error.js";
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

/**
 * The deps an action runs against, resolved ONCE per action: the envelope's
 * conversation, or the focused one when `bindFocused` (an action on ONE chat
 * that names none). The conversation's store, controller, checkpoints, folder
 * and pins are then fixed for the whole action — the shared deps expose the
 * focused chat through getters, so an `await` followed by a focus change would
 * otherwise retarget the rest of the action into another chat.
 */
export function resolveActionDeps(
  deps: IpcServerDeps,
  sessionId?: string,
  bindFocused = false
): IpcServerDeps {
  const named = sessionId?.trim();
  if (!named && !bindFocused) return deps;
  const focusedId = deps.store.getState().sessionId;
  const target = named || focusedId;
  const scoped = deps.sessionDeps?.(target);
  if (!scoped) {
    if (target === focusedId) return deps;
    throw new IpcRequestError(404, `Session ${target} is not open in this runtime`);
  }
  // Own properties over the shared deps — `defineProperty`, not assignment:
  // the host's deps expose the focused conversation through getters.
  return Object.create(deps, Object.getOwnPropertyDescriptors(scoped)) as IpcServerDeps;
}

/**
 * Methods that may make a saved, not-live chat live for themselves (never
 * focus it): a send, the Design tab's page methods — its `?view=design`
 * route opens the owning chat the same way, so a page of a released chat
 * works in every view — and the saves an editor hands over as its chat leaves
 * the screen, which arrive once the chat is released.
 */
const SESSION_OPENING_METHODS = new Set<string>([
  "sendMessage",
  "updateEmailDraft",
  ...IPC_CANVAS_METHODS,
  ...IPC_DESIGN_REQUEST_METHODS,
  ...IPC_DESIGN_HISTORY_METHODS
]);

/**
 * `resolveActionDeps`, except that a send addressed to a saved chat that is
 * not live opens it in the background — the window keeps its chat (headless
 * session control, e.g. `mokun mcp`). `release` hands the chat back to the
 * host's idle policy once the action is done.
 */
export function acquireActionDeps(
  deps: IpcServerDeps,
  method: string,
  sessionId?: string
): { deps: IpcServerDeps; release: () => void } {
  const target = sessionId?.trim();
  if (
    target &&
    SESSION_OPENING_METHODS.has(method) &&
    target !== deps.store.getState().sessionId &&
    !deps.sessionDeps?.(target)
  ) {
    const opened = deps.openSessionDeps?.(target);
    if (opened) {
      const scoped = Object.create(
        deps,
        Object.getOwnPropertyDescriptors(opened.deps)
      ) as IpcServerDeps;
      return { deps: scoped, release: opened.release };
    }
  }
  const bindFocused = (IPC_SESSION_SCOPED_METHODS as ReadonlySet<string>).has(method);
  return { deps: resolveActionDeps(deps, sessionId, bindFocused), release: () => {} };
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
          tier === "companion" && method === "resolvePermission"
            ? translateCompanionResolvePermission(
                deps,
                companionScopeOf(deps, params, sessionId),
                params
              )
            : params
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
              : scrubCompanionResult(method, projected, companionScopeOf(deps, params, sessionId));
          }
        }
        throw new IpcRequestError(404, `Unknown action: ${method}`);
      } finally {
        release();
      }
    }
  };
}

export function createIpcActionProcessors(context: IpcActionRouterContext): IpcActionProcessor[] {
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
    },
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
    },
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
    },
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
    ...projectFileProcessors(context),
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
