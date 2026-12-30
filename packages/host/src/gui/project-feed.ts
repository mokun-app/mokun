// Focused-chat feeds: the settled file changes of the project, working copy and
// working folder a client's explorers show, and the write notifications that move them.
import path from "node:path";
import { workspaceChangeFeed, type WorkspaceChangeBatch } from "@mokun/runtime";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { isInsideRoot, projectReadOnlyRoots } from "./knowledge-roots.js";
import { focusedProjectOf, type FocusCell } from "./focus-cell.js";
import { effectiveWorkingFolder, focusedProject } from "@mokun/runtime";
import { scopeWorkingCopyRoot } from "./session-worktree-wiring.js";

/** Read-only roots of every project this runtime served (the freshness watchers). */
export function knownProjectReadOnlyRoots(ctx: Pick<GuiRuntimeContext, "projects">): string[] {
  return [...new Set(ctx.projects.known().flatMap(projectReadOnlyRoots))];
}

/**
 * Settled change batches of every read-only root of the projects this
 * runtime served: the same shared feeds the knowledge freshness watcher reads,
 * rebound whenever a project's context is rebuilt (a root attached or removed).
 */
export function followKnownReadOnlyRoots(
  ctx: Pick<GuiRuntimeContext, "projects" | "isChatMode" | "workspaceRoot">,
  listener: (root: string, batch: WorkspaceChangeBatch) => void,
  feedFor: (
    root: string
  ) => Pick<ReturnType<typeof workspaceChangeFeed>, "onSettled"> = workspaceChangeFeed
): () => void {
  const bound = new Map<string, () => void>();
  const rebind = (): void => {
    const wanted = new Set(knownProjectReadOnlyRoots(ctx).map((root) => path.resolve(root)));
    for (const [root, stop] of bound) {
      if (wanted.has(root)) continue;
      stop();
      bound.delete(root);
    }
    for (const root of wanted) {
      if (!bound.has(root)) {
        bound.set(
          root,
          feedFor(root).onSettled((batch) => listener(root, batch))
        );
      }
    }
  };
  rebind();
  const stopRebuilt = ctx.projects.onRebuilt(rebind);
  return () => {
    stopRebuilt();
    for (const stop of bound.values()) stop();
    bound.clear();
  };
}

/** The roots whose feeds the explorers of the chat `focus` shows read: its project, then the folders of its own. */
function focusedFeedRoots(
  ctx: Pick<GuiRuntimeContext, "isChatMode" | "workspaceRoot" | "projects">,
  focus: FocusCell
): string[] {
  const roots = [focusedProjectOf(ctx, focus).root];
  if (!focus.hasFocus()) return roots;
  const workingCopy = scopeWorkingCopyRoot(ctx, focus.focused());
  if (workingCopy) roots.push(workingCopy);
  const folder = effectiveWorkingFolder(ctx, focus.focused());
  if (folder) roots.push(path.resolve(folder.path));
  return roots;
}

/** Positional fold: the project's counter moves in the high part, the chat's own folders' in the low part. */
const FEED_REVISION_STRIDE = 2 ** 20; // @provenance design

/** One counter for the focused chat's feeds (`workspaceFilesRevision`): any settled change moves it. */
export function focusedFilesRevision(
  ctx: Pick<GuiRuntimeContext, "isChatMode" | "workspaceRoot" | "projects">,
  focus: FocusCell
): number {
  const [project = 0, ...own] = focusedFeedRoots(ctx, focus).map(
    (root) => workspaceChangeFeed(root).revision
  );
  return project * FEED_REVISION_STRIDE + own.reduce((sum, revision) => sum + revision, 0);
}

/**
 * File-change settles of the focused chat's explorers — its project and the
 * folders of its own: the subscription moves with focus and with the chat's
 * folders (a rebind also fires once, so clients re-read at once).
 */
export function followFocusedProjectFeed(
  ctx: Pick<GuiRuntimeContext, "isChatMode" | "workspaceRoot" | "projects" | "sessionHost">,
  focus: FocusCell,
  listener: () => void
): () => void {
  let boundRoots: string[] = [];
  let unbind: Array<() => void> = [];
  const bind = (): boolean => {
    const roots = focusedFeedRoots(ctx, focus);
    if (roots.length === boundRoots.length && roots.every((root, i) => root === boundRoots[i])) {
      return false;
    }
    for (const stop of unbind) stop();
    boundRoots = roots;
    unbind = roots.map((root) => workspaceChangeFeed(root).onSettled(() => listener()));
    return true;
  };
  bind();
  const rebind = () => {
    if (bind()) listener();
  };
  const stopFocus = focus.onChange(rebind);
  const stopFolders = ctx.sessionHost.onFoldersChange(rebind);
  return () => {
    for (const stop of unbind) stop();
    stopFocus();
    stopFolders();
  };
}

/**
 * A write landed: the feeds of the projects and the live chats' own folders its
 * paths live in (else the shown project's) settle.
 */
export function notifyProjectFilesChanged(
  ctx: Pick<GuiRuntimeContext, "isChatMode" | "workspaceRoot" | "projects" | "sessionHost">,
  paths: string[]
): void {
  const candidates = [
    ...ctx.projects.known().map((project) => project.root),
    ...ctx.projects
      .known()
      .flatMap((project) => (project.workingFolder ? [project.workingFolder] : [])),
    ...ctx.sessionHost
      .liveScopes()
      .flatMap((scope) => [scope.workingFolder, scopeWorkingCopyRoot(ctx, scope)])
      .filter((root): root is string => Boolean(root))
  ];
  const roots = [...new Set(candidates)].filter((root) =>
    paths.some((candidate) => isInsideRoot(candidate, root))
  );
  for (const root of roots.length > 0 ? roots : [focusedProject(ctx).root]) {
    workspaceChangeFeed(root).notifyChanged(paths);
  }
}
