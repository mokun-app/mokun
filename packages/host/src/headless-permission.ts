import {
  isOsShellSandboxActive,
  ownedResourcesOfSession,
  sessionScratchRel,
  resolvePermissionAskPreflight,
  type PermissionAskHostContext,
  type PermissionController,
  type PermissionRejectCode,
  type PermissionResolution,
  type ProviderToolCall
} from "@mokun/runtime";

/**
 * What a run with nobody to ask answers a parked ask with: that the call needs
 * the user's approval (the model is told to stay local or say what the user
 * must approve). Where the runtime gives a code of its own, or flags the call,
 * an ask that is not forced says that instead.
 */
export function headlessRefusal(
  forced: boolean,
  denyCode?: PermissionRejectCode,
  flagged = false
): Extract<PermissionResolution, { allowed: false }> {
  if (forced) return { allowed: false, code: "needs_user_approval" };
  const plain = flagged ? "needs_user_confirmation" : "needs_user_approval";
  return { allowed: false, code: denyCode ?? plain };
}

/**
 * The headless run's `permissionController.ask`: the runtime's verdict model,
 * with no dialog to fall back on. A plain ask is refused for want of an approval, a flagged one with its own code; a forced ask (the
 * user's own decision for this call — a URL that leaves the machine, an
 * untrusted-content flow) is refused with the reason, never answered by the
 * run's own sandbox or auto-approve.
 */
export function resolveHeadlessPermissionAsk(input: {
  workspaceRoot: string;
  dangerouslySkipSandbox: boolean;
  toolCall: ProviderToolCall;
  askReason: string;
  askContext?: { rememberablePathPrefix?: string; forceDialog?: boolean };
  /** What this run created itself (`ownedResourcesOfSession`). */
  ownedResources?: PermissionAskHostContext["ownedResources"];
}): boolean | PermissionResolution {
  const { workspaceRoot, toolCall, askContext } = input;
  const forced = askContext?.forceDialog === true;
  const preflight = resolvePermissionAskPreflight({
    toolName: toolCall.function.name,
    toolArgumentsJson: toolCall.function.arguments,
    askReason: input.askReason,
    ...(askContext?.rememberablePathPrefix
      ? { rememberPathPrefix: askContext.rememberablePathPrefix }
      : {}),
    workspaceRoot,
    osSandboxActive: isOsShellSandboxActive(),
    shellAutoApprove: input.dangerouslySkipSandbox,
    allowedCommands: [],
    commitsAllowed: true,
    forced,
    ...(input.ownedResources ? { ownedResources: input.ownedResources } : {})
  });
  if (preflight.kind === "allow") return true;
  if (preflight.kind === "deny") return preflight.resolution;
  return headlessRefusal(forced, preflight.denyCode, preflight.prompt.flagged);
}

/**
 * The permission half of a headless controller's deps: the verdict model above
 * for an ask, and the host facts (sandbox, auto-approve, what the run created
 * itself) the middleware preflights with before it parks one.
 */
export function headlessPermissionWiring(input: {
  workspaceRoot: string;
  sessionId: string;
  dangerouslySkipSandbox: boolean;
}): {
  permissionController: PermissionController;
  getPermissionAskContext: () => PermissionAskHostContext;
} {
  const { workspaceRoot, sessionId, dangerouslySkipSandbox } = input;
  return {
    permissionController: {
      ask: (toolCall, askReason, _lifecycle, askContext) =>
        Promise.resolve(
          resolveHeadlessPermissionAsk({
            workspaceRoot,
            dangerouslySkipSandbox,
            toolCall,
            askReason,
            ownedResources: ownedResourcesOfSession(sessionId),
            ...(askContext ? { askContext } : {})
          })
        )
    },
    getPermissionAskContext: () => ({
      osSandboxActive: isOsShellSandboxActive(),
      shellAutoApprove: dangerouslySkipSandbox,
      allowedCommands: [],
      commitsAllowed: true,
      ownedResources: ownedResourcesOfSession(sessionId),
      ownScratchFolder: sessionScratchRel(sessionId)
    })
  };
}
