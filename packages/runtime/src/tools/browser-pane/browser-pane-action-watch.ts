/**
 * What an agent action changed beside its own effect: tabs it opened or
 * closed (a click on a `target=_blank` link, a script closing its window),
 * downloads it started and uncaught exceptions the page threw meanwhile. The
 * answer carries each in a line, so the agent never acts on a tab it no longer
 * drives or takes a file for missing.
 */

import { paneDeadlineMs } from "./browser-pane-deadline.js";
import type { BrowserPaneDownloadNote, BrowserPaneDownloads } from "./browser-pane-downloads.js";
import type { BrowserPanePageSession } from "./browser-pane-page-session.js";
import type { BrowserPanePageErrors, BrowserPaneTabChange } from "./browser-pane-types.js";

export interface ActionChanges {
  tabChange?: BrowserPaneTabChange;
  pageErrors?: BrowserPanePageErrors;
  downloads?: BrowserPaneDownloadNote[];
}

/**
 * Take the tab, error and download baseline before an action; `finish` reports
 * what differs after it. A download that started gets half the action deadline
 * to complete, so a small file is already saved in the answer.
 */
export function watchAction(
  session: BrowserPanePageSession,
  downloads?: BrowserPaneDownloads
): { finish: () => Promise<ActionChanges> } {
  const before = session.tabs();
  const errors = session.watchPageErrors();
  const downloadMark = downloads?.mark();
  return {
    async finish() {
      const started = await downloadMark?.finish(Math.round(paneDeadlineMs("action") / 2));
      const after = session.tabs();
      const active = after.find((tab) => tab.active);
      const known = new Set(before.map((tab) => tab.id));
      const open = new Set(after.map((tab) => tab.id));
      const opened = after.filter((tab) => !known.has(tab.id)).length;
      const closed = before.filter((tab) => !open.has(tab.id)).length;
      const switched = active !== undefined && active.id !== before.find((tab) => tab.active)?.id;
      const pageErrors = errors.report();
      return {
        ...(active && (opened > 0 || closed > 0 || switched)
          ? {
              tabChange: {
                count: after.length,
                activeTab: active.id,
                url: active.url,
                ...(opened > 0 ? { opened } : {}),
                ...(closed > 0 ? { closed } : {})
              }
            }
          : {}),
        ...(started?.length ? { downloads: started } : {}),
        ...(pageErrors ? { pageErrors } : {})
      };
    }
  };
}
