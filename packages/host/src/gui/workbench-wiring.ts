// ── Workbench wiring ───────────────────────────────────────────────────────
// Host side of the surfaces beside the chat: the git strip of the code
// session a view shows (runtime `GitStripMonitor`), the change signal for it and the
// per-session browser panes, and starting a suggested side task as a new
// background conversation. Policy (what a strip button asks, what a side
// task is) stays in the runtime; this only resolves scopes and roots.
import {
  BrowserPaneCookieJar,
  browserPaneCookieJarPath,
  GitStripMonitor,
  sharedSealingStore,
  unknownErrorMessage,
  workspaceChangeFeed,
  type IpcServerDeps
} from "@mokun/runtime";

import type { FocusCell } from "./focus-cell.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { openBackgroundSession } from "./ipc-session-deps.js";
import { setPullRequestCare, stripWithCare } from "./pull-request-care-wiring.js";
import { isScopeBusy } from "./session-scope.js";
import { getEffectiveWorkspaceRoot } from "./session-worktree-wiring.js";
import { workbenchHub, type WorkbenchHub } from "./workbench-hub.js";

export { workbenchHub };

/**
 * The browser panes' one cookie profile for this runtime: every chat's pane
 * signs in with it (incognito chats excepted — `session-scope-seed.ts`).
 */
export function browserPaneCookieJar(ctx: GuiRuntimeContext): BrowserPaneCookieJar {
  const hub = workbenchHub(ctx);
  hub.cookies ??= new BrowserPaneCookieJar({
    filePath: browserPaneCookieJarPath(ctx.configDir),
    store: sharedSealingStore(ctx.configDir)
  });
  return hub.cookies;
}

/** Root of the code session a view shows, or null (chat mode, nothing focused). */
function focusedCodeRoot(ctx: GuiRuntimeContext, focus: FocusCell): string | null {
  if (ctx.isChatMode || !focus.hasFocus()) return null;
  return getEffectiveWorkspaceRoot(ctx, focus.focused());
}

function startGitStrip(
  ctx: GuiRuntimeContext,
  hub: WorkbenchHub,
  focus: FocusCell
): GitStripMonitor {
  const strip = new GitStripMonitor({
    resolveRoot: () => focusedCodeRoot(ctx, focus),
    onChange: () => hub.notify()
  });
  // Disk changes of the focused root (re-subscribed when focus moves to another root),
  // focus itself, and run activity (a commit or push changes no watched file).
  let watchedRoot: string | null = null;
  let unwatch: (() => void) | null = null;
  const follow = () => {
    const root = focusedCodeRoot(ctx, focus);
    if (root !== watchedRoot) {
      unwatch?.();
      watchedRoot = root;
      unwatch = root ? workspaceChangeFeed(root).onSettled(() => strip.refresh()) : null;
    }
    strip.refresh();
  };
  // A finished run may have pushed or opened a pull request: that is asked for now, not at the next poll.
  let running: string | null = null;
  const followRun = () => {
    strip.refresh();
    const shown = focus.hasFocus() ? focus.focused() : undefined;
    const before = running;
    running = shown && isScopeBusy(shown) ? shown.sessionId : null;
    if (before !== null && running === null && shown?.sessionId === before) {
      strip.refreshPullRequest();
    }
  };
  const stops = [
    focus.onChange(follow),
    // The shown chat can get or lose its worktree without the focus moving.
    ctx.sessionHost.onFoldersChange(follow),
    ctx.sessionHost.onActivityChange(followRun)
  ];
  // A closed view takes its strip and everything it followed with it.
  focus.onDispose?.(() => {
    for (const stop of stops) stop();
    unwatch?.();
    strip.dispose();
  });
  follow();
  return strip;
}

export function workbenchIpcDeps(
  ctx: GuiRuntimeContext,
  focus: FocusCell
): Required<
  Pick<
    IpcServerDeps,
    | "getGitStrip"
    | "refreshGitStripPullRequest"
    | "refreshGitStrip"
    | "subscribeWorkbenchState"
    | "setPullRequestCare"
    | "startSideTask"
  >
> {
  const hub = workbenchHub(ctx);
  const strip = () => {
    let monitor = hub.strips.get(focus);
    if (!monitor) hub.strips.set(focus, (monitor = startGitStrip(ctx, hub, focus)));
    return monitor;
  };
  return {
    getGitStrip: () => {
      const current = strip().current();
      return focus.hasFocus() ? stripWithCare(ctx, focus.focused().sessionId, current) : current;
    },
    setPullRequestCare: setPullRequestCare(ctx, () => strip().current()),
    refreshGitStripPullRequest: () => strip().refreshPullRequest(),
    refreshGitStrip: () => strip().refresh(),
    subscribeWorkbenchState: (listener) => {
      strip();
      hub.listeners.add(listener);
      return () => hub.listeners.delete(listener);
    },
    startSideTask: ({ prompt, fromSessionId }) => {
      const from = ctx.sessionHost.get(fromSessionId);
      const workspace = from?.workspaceOverride ?? undefined;
      // A git checkout gets its own worktree, so the side task never edits
      // the files the current chat is working on.
      const inGit = !ctx.isChatMode && strip().current() !== null;
      const created = focus.createSession(false, workspace, {
        background: true,
        ...(inGit ? { useWorktree: true } : {})
      });
      const opened = openBackgroundSession(ctx, created.sessionId);
      if (!opened) throw new Error("The new conversation could not be opened.");
      const { agentController, store } = opened.deps;
      try {
        // The prompt is model-written, so the new chat treats it as outside content.
        void agentController
          .sendComposer(prompt, { untrustedInput: { text: prompt } })
          .catch((error: unknown) => {
            console.error("[workbench] side task failed to start:", error);
            store.setState((prev) => ({ ...prev, generating: false, isLoading: false }));
            store.applyNotice("start_failed", {
              source: "side_task",
              detail: unknownErrorMessage(error)
            });
          });
      } finally {
        opened.release();
      }
      ctx.ipcServer.broadcastSessionListUpdated();
      return Promise.resolve({ sessionId: created.sessionId });
    }
  };
}
