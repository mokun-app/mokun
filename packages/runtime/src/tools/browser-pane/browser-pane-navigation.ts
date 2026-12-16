/**
 * Opening an address and stepping the history of the active tab, for the
 * agent and the user alike.
 */

import { PAGE_HISTORY_LABELS, type PageHistoryDirection } from "./browser-pane-actions.js";
import { watchAction } from "./browser-pane-action-watch.js";
import { admitPaneAddress } from "./browser-pane-admit.js";
import { openFailure } from "./browser-pane-connection.js";
import type { BrowserPaneDownloads } from "./browser-pane-downloads.js";
import type { BrowserPaneLifecycle } from "./browser-pane-lifecycle.js";
import type { BrowserPaneLocalFiles, LocalFileResolver } from "./browser-pane-local-files.js";
import type { BrowserPaneNetworkGuard } from "./browser-pane-network-guard.js";
import type { BrowserPanePageSession } from "./browser-pane-page-session.js";
import { NO_PAGE_ERROR } from "./browser-pane-tabs.js";
import {
  gotoPage,
  historyStep,
  openTabStep,
  paneResult,
  refreshPaneSession
} from "./browser-pane-host-state.js";
import type { BrowserPaneActionResult, BrowserPaneActor } from "./browser-pane-types.js";

/** How an opening of a page is allowed: which local files, and a private-network host the user approved. */
export interface BrowserPaneNavigateOptions {
  resolveLocalFile?: LocalFileResolver;
  /** The permission plane let the agent open this device on the user's network; the pane trusts its host. */
  trustPrivateHost?: boolean;
  /** The address came from a paired phone (see `admitPaneAddress`). */
  remote?: boolean;
  /** Where a scheme-less address naming an existing file resolves. */
  workspaceRoot?: string;
}

export interface PaneNavigationParts {
  localFiles: BrowserPaneLocalFiles;
  guard: BrowserPaneNetworkGuard;
  life: BrowserPaneLifecycle;
  downloads: BrowserPaneDownloads;
}

const OPENED_BESIDE_USER_TAB =
  "Opened in a new tab; the user's own tab stays as it was (switch_tab returns to it).";

export interface PaneNavigationHooks {
  /** The agent opened a page while the pane was unwatched. */
  reveal: () => void;
  record: (actor: BrowserPaneActor, label: string) => void;
  notify: () => void;
}

export async function openPaneAddress(
  parts: PaneNavigationParts,
  hooks: PaneNavigationHooks,
  url: string,
  actor: BrowserPaneActor,
  options: BrowserPaneNavigateOptions,
  searchTemplate: (() => string) | undefined
): Promise<BrowserPaneActionResult> {
  const { localFiles, guard, life, downloads } = parts;
  const admitted = await admitPaneAddress(
    { localFiles, guard },
    url,
    actor,
    actor === "user" && searchTemplate ? { ...options, searchTemplate: searchTemplate() } : options
  );
  if (!admitted.ok) {
    const live = life.live();
    if (admitted.refusedUrl && live) {
      live.loadErrors.fail(live.page, { url: admitted.refusedUrl, message: admitted.error });
    }
    return paneResult(localFiles, live, { ok: false, error: admitted.error });
  }
  let session: BrowserPanePageSession;
  try {
    session = await life.ensure();
  } catch (error) {
    return paneResult(localFiles, null, {
      ok: false,
      error: openFailure(error)
    });
  }
  life.arm();
  if (actor === "agent" && !life.isWatched) hooks.reveal();
  // A tab the user lent keeps its page: what they typed there is theirs.
  const besideUserTab = actor === "agent" && session.activeIsBorrowed;
  if (besideUserTab) {
    const tab = await openTabStep(session);
    if (!tab.ok) return paneResult(localFiles, session, tab);
  }
  session.markLoading();
  const watch = watchAction(session, downloads);
  const opened = await gotoPage(session, admitted.url, () => guard.takeRefusal());
  await refreshPaneSession(session, hooks.notify);
  if (opened.ok) hooks.record(actor, `Opened ${admitted.label}`);
  return paneResult(localFiles, session, {
    ...opened,
    ...(besideUserTab && opened.ok
      ? { detail: [opened.detail, OPENED_BESIDE_USER_TAB].filter(Boolean).join(" ") }
      : {}),
    changes: await watch.finish()
  });
}

export async function stepPaneHistory(
  parts: Pick<PaneNavigationParts, "localFiles" | "life">,
  hooks: PaneNavigationHooks,
  actor: BrowserPaneActor,
  direction: PageHistoryDirection
): Promise<BrowserPaneActionResult> {
  const { localFiles, life } = parts;
  const session = life.live();
  if (!session) return paneResult(localFiles, null, { ok: false, error: NO_PAGE_ERROR });
  life.arm();
  session.markLoading();
  // Only the agent's reload must show current truth, and only the agent must never
  // send a form again unasked; a user's step behaves like a browser's.
  const agent = actor === "agent";
  const outcome = await historyStep(session, direction, {
    bypassCache: agent,
    holdResubmits: agent
  });
  await refreshPaneSession(session, hooks.notify);
  if (outcome.ok) hooks.record(actor, PAGE_HISTORY_LABELS[direction]);
  return paneResult(localFiles, session, outcome);
}
