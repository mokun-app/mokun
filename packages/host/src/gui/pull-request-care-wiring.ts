// ── Pull request care wiring ───────────────────────────────────────────────
// What the runtime's pull request care reads and does in this host: which
// chats are this project's, whether one is busy, and opening one to tell it
// news. Code runtimes only: a chat project has no pull request.
import {
  listSessions,
  PullRequestCareService,
  unknownErrorMessage,
  type GitStripSnapshot,
  type IpcServerDeps,
  type PermissionAskHostContext
} from "@mokun/runtime";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { openBackgroundSession } from "./ipc-session-deps.js";
import { isScopeBusy } from "./session-scope.js";
import { getEffectiveWorkspaceRoot } from "./session-worktree-wiring.js";
import { workbenchHub } from "./workbench-hub.js";

const services = new WeakMap<GuiRuntimeContext, PullRequestCareService>();

/** Starts the care of this project's chats once; returns the stop function. */
export function startPullRequestCare(ctx: GuiRuntimeContext): () => void {
  if (ctx.isChatMode || ctx.headlessRun !== undefined || !ctx.workspaceRoot) return () => {};
  const ownChats = new Set(listSessions(ctx.workspaceRoot).map((meta) => meta.id));
  const service = new PullRequestCareService({
    serves: (sessionId) => ownChats.has(sessionId),
    folderOf: (sessionId) =>
      getEffectiveWorkspaceRoot(
        ctx,
        ctx.sessionHost.get(sessionId) ?? { sessionId, workspaceOverride: null }
      ),
    isBusy: (sessionId) => {
      const live = ctx.sessionHost.get(sessionId);
      return live !== undefined && isScopeBusy(live);
    },
    openChat: (sessionId) => {
      const opened = openBackgroundSession(ctx, sessionId);
      if (!opened) return null;
      const { agentController, store } = opened.deps;
      return {
        store,
        send: (text, options) => agentController.sendComposer(text, options),
        release: opened.release
      };
    },
    onChange: () => workbenchHub(ctx).notify(),
    onActivityChange: (listener) => ctx.sessionHost.onActivityChange(listener)
  });
  services.set(ctx, service);
  return () => {
    service.stop();
    services.delete(ctx);
  };
}

/** The strip of a chat with the pull request it, or another chat, looks after. */
export function stripWithCare(
  ctx: GuiRuntimeContext,
  sessionId: string,
  strip: GitStripSnapshot | null
): GitStripSnapshot | null {
  const service = services.get(ctx);
  if (!strip || !service) return strip;
  const care = service.view(sessionId);
  if (care) return { ...strip, care };
  const url = strip.pullRequest?.url;
  return url && service.lookedAfterElsewhere(sessionId, url)
    ? { ...strip, careElsewhere: true }
    : strip;
}

export function setPullRequestCare(
  ctx: GuiRuntimeContext,
  strip: () => GitStripSnapshot | null
): NonNullable<IpcServerDeps["setPullRequestCare"]> {
  return async (sessionId, options) => {
    const service = services.get(ctx);
    if (!service) return { success: false, reason: "Pull requests are looked after in projects." };
    if (!options) {
      service.end(sessionId);
      return { success: true };
    }
    const pullRequest = strip()?.pullRequest;
    if (pullRequest?.state !== "open" && pullRequest?.state !== "draft")
      return { success: false, reason: "This branch has no open pull request." };
    if (service.lookedAfterElsewhere(sessionId, pullRequest.url))
      return { success: false, reason: "Another chat looks after this pull request." };
    try {
      await service.set(sessionId, pullRequest, options);
      return { success: true };
    } catch (error) {
      return { success: false, reason: unknownErrorMessage(error) };
    }
  };
}

/** What a push of this chat reads (`permission-push-ask.ts`). */
export function pullRequestPushOf(
  ctx: GuiRuntimeContext,
  sessionId: string
): Pick<PermissionAskHostContext, "pullRequestPush"> {
  const service = services.get(ctx);
  const consent = service?.pushConsent(sessionId);
  return service && consent
    ? { pullRequestPush: { ...consent, allow: () => service.allowPush(sessionId) } }
    : {};
}
