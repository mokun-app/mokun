/**
 * One agent action on the active tab: queued in call order, bounded, watched
 * for the changes it causes, and answered with what the page shows after it.
 */

import type { Page } from "playwright";
import type { PaneActionOutcome } from "./browser-pane-actions.js";
import { watchAction } from "./browser-pane-action-watch.js";
import type { BrowserPaneAgentActivity } from "./browser-pane-activity.js";
import type { BrowserPaneDownloads } from "./browser-pane-downloads.js";
import type { BrowserPaneInputLane } from "./browser-pane-input-lane.js";
import type { BrowserPaneIntentTracker } from "./browser-pane-intent.js";
import type { BrowserPaneLifecycle } from "./browser-pane-lifecycle.js";
import type { BrowserPaneLocalFiles } from "./browser-pane-local-files.js";
import type { BrowserPanePageSession } from "./browser-pane-page-session.js";
import { NO_PAGE_ERROR } from "./browser-pane-tabs.js";
import { paneDeadlineMs } from "./browser-pane-deadline.js";
import { paneResult, refreshPaneSession, runPaneAction } from "./browser-pane-host-state.js";
import type { BrowserPaneActionResult, BrowserPaneActor } from "./browser-pane-types.js";

export interface PaneAgentActionParts {
  activity: BrowserPaneAgentActivity;
  /** The agent's page actions, one at a time in call order. */
  agentLane: BrowserPaneInputLane;
  /** The user's input lane: its pointer is forgotten before the agent acts. */
  input: BrowserPaneInputLane;
  intent: BrowserPaneIntentTracker;
  downloads: BrowserPaneDownloads;
  life: BrowserPaneLifecycle;
  localFiles: BrowserPaneLocalFiles;
}

export function runAgentAction(
  parts: PaneAgentActionParts,
  hooks: {
    record: (actor: BrowserPaneActor, label: string) => void;
    notify: () => void;
  },
  run: (page: Page, session: BrowserPanePageSession) => Promise<PaneActionOutcome>,
  budgetMs: number = paneDeadlineMs("navigate")
): Promise<BrowserPaneActionResult> {
  const { activity, agentLane, input, intent, downloads, life, localFiles } = parts;
  const session = life.live();
  if (!session) {
    return Promise.resolve(paneResult(localFiles, null, { ok: false, error: NO_PAGE_ERROR }));
  }
  return activity.track(() =>
    agentLane.inOrder(async () => {
      if (session.isClosed)
        return paneResult(localFiles, null, { ok: false, error: NO_PAGE_ERROR });
      life.arm();
      await input.forgetPointer();
      const watch = watchAction(session, downloads);
      const outcome = await intent.during(session, () => runPaneAction(session, run, budgetMs));
      await session.whenAdopted();
      await refreshPaneSession(session, hooks.notify);
      if (outcome.ok && outcome.label) hooks.record("agent", outcome.label);
      return paneResult(localFiles, session, {
        ok: outcome.ok,
        ...(outcome.detail ? { detail: outcome.detail } : {}),
        ...(outcome.error ? { error: outcome.error } : {}),
        changes: await watch.finish()
      });
    })
  );
}
