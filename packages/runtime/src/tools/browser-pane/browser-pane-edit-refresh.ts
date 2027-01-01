/**
 * After a run that changed files, or a restore of them, the pane shows the project's own page as it is
 * now. A plain server never tells a page that its files changed, so the page a run
 * just improved would go on showing the old state beside "done".
 *
 * Left alone: a page that holds an open socket (a dev server's hot reload, which
 * keeps more state than a reload does), one loaded after the last edit, one with
 * something typed into it, and every page that is not the project's own.
 */
import { statSync } from "node:fs";
import path from "node:path";
import type { Page, WebSocket } from "playwright";

import type { CheckpointManager } from "../../checkpoints/checkpoint-manager.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { devServerOriginsOfSession, isDevServerUrl } from "./browser-pane-dev-origins.js";

const openSockets = new WeakMap<Page, Set<WebSocket>>();

/** Keep count of a new tab's open sockets. */
export function watchLiveSockets(page: Page): void {
  const open = new Set<WebSocket>();
  openSockets.set(page, open);
  page.on("websocket", (socket) => {
    open.add(socket);
    socket.on("close", () => open.delete(socket));
  });
}

/** When the page was loaded and whether it holds unsent input. */
const PAGE_AGE_SCRIPT = `(() => ({
  loadedAt: performance.timeOrigin,
  typed: [...document.querySelectorAll("input,textarea,select")].some((el) =>
    el.tagName === "SELECT"
      ? [...el.options].some((o) => o.selected !== o.defaultSelected) && [...el.options].some((o) => o.defaultSelected)
      : el.type === "checkbox" || el.type === "radio"
        ? el.checked !== el.defaultChecked
        : el.type !== "hidden" && el.value !== el.defaultValue)
}))()`;

/** Whether `page` still shows the state before an edit made at `editedAt`. */
export async function showsStateBefore(page: Page, editedAt: number): Promise<boolean> {
  if ((openSockets.get(page)?.size ?? 0) > 0) return false;
  const age: { loadedAt: number; typed: boolean } = await page.evaluate(PAGE_AGE_SCRIPT);
  return !age.typed && age.loadedAt < editedAt;
}

type RunFiles = Pick<CheckpointManager, "listRuns" | "listRunFiles" | "workspaceRoot">;

/** When the newest run last changed a file of the project; undefined when it changed none. */
export function lastEditOfRun(checkpoints: RunFiles): number | undefined {
  const run = checkpoints.listRuns().find((candidate) => !candidate.user);
  if (!run) return undefined;
  const times = checkpoints.listRunFiles(run.runId).map(({ relPath }) => {
    const file = path.resolve(checkpoints.workspaceRoot, relPath);
    // A deleted file has no time of its own: the page may still show it.
    return statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? Date.now();
  });
  return times.length > 0 ? Math.max(...times) : undefined;
}

export interface EditRefreshDeps {
  sessionId: string;
  store: {
    getState(): { generating: boolean };
    subscribe(listener: (state: { generating: boolean }) => void): () => void;
  };
  pane: {
    isOpen(): boolean;
    state(): { url: string } | null;
    refreshAfterEdit(editedAt: number): Promise<void>;
  };
  checkpoints: () => RunFiles;
}

/** Load the shown page again when it is the project's own and older than the edit. */
export async function refreshOwnPage(
  shown: { sessionId: string; workspaceRoot: string; pane: EditRefreshDeps["pane"] },
  lastEdit: () => number | undefined
): Promise<void> {
  try {
    if (!shown.pane.isOpen()) return;
    const origins = devServerOriginsOfSession(shown.workspaceRoot, shown.sessionId);
    if (!isDevServerUrl(shown.pane.state()?.url, origins)) return;
    const editedAt = lastEdit();
    if (editedAt !== undefined) await shown.pane.refreshAfterEdit(editedAt);
  } catch (error) {
    noteSuppressedError("browser-pane-edit-refresh.refreshOwnPage", error, "best-effort");
  }
}

/** Refresh the shown page at the end of each run that changed files; returns the way to stop. */
export function refreshPageAfterRuns(deps: EditRefreshDeps): () => void {
  let running = deps.store.getState().generating;
  const ended = async (): Promise<void> => {
    const checkpoints = deps.checkpoints();
    await refreshOwnPage(
      { sessionId: deps.sessionId, workspaceRoot: checkpoints.workspaceRoot, pane: deps.pane },
      () => lastEditOfRun(checkpoints)
    );
  };
  return deps.store.subscribe(({ generating }) => {
    if (running && !generating) void ended();
    running = generating;
  });
}
