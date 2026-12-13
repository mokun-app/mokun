/**
 * What the agent reads off the active tab — the accessibility snapshot, the
 * page text, a screenshot, the console / network log and `evaluate`. Every
 * read goes through `guardedPageCall`: let go on a dialog, a deadline or a
 * stopped turn instead of hanging with the page.
 */

import { pageSnapshot, pageText, type PaneSnapshotOptions } from "./browser-pane-actions.js";
import { guardedPageCall } from "./browser-pane-agent-guard.js";
import type { BrowserPaneEvaluateResult } from "./browser-pane-diagnostics.js";
import {
  screenshotActiveTab,
  type PaneLogRead,
  type PaneScreenshot
} from "./browser-pane-host-state.js";
import type { BrowserPaneInputLane } from "./browser-pane-input-lane.js";
import type { BrowserPanePageSession } from "./browser-pane-page-session.js";
import { racePageRead } from "./browser-pane-page-state.js";
import type { BrowserPaneZoomOptions } from "./browser-pane-zoom.js";

export interface PageRead {
  url: string;
  title: string;
}

export class BrowserPaneAgentReads {
  constructor(
    private readonly deps: {
      session: () => BrowserPanePageSession;
      shownUrl: (session: BrowserPanePageSession) => string;
      /** The agent's action order: a script that may change the page waits its turn. */
      lane: BrowserPaneInputLane;
    }
  ) {}

  async snapshot(options: PaneSnapshotOptions): Promise<PageRead & { snapshot: string }> {
    const session = this.deps.session();
    return guardedPageCall(session, async () => {
      const { snapshot } = await pageSnapshot(session.page, options);
      await session.refreshTitle();
      return { url: this.deps.shownUrl(session), title: session.title, snapshot };
    });
  }

  async text(
    maxChars: number | undefined
  ): Promise<PageRead & { text: string; truncated: boolean }> {
    const session = this.deps.session();
    return guardedPageCall(session, async () => {
      const { text, truncated } = await pageText(session.page, maxChars);
      await session.refreshTitle();
      return { url: this.deps.shownUrl(session), title: session.title, text, truncated };
    });
  }

  async screenshot(zoom?: BrowserPaneZoomOptions): Promise<PaneScreenshot> {
    const session = this.deps.session();
    return guardedPageCall(session, () => screenshotActiveTab(session, zoom));
  }

  async evaluate(expression: string): Promise<BrowserPaneEvaluateResult> {
    const session = this.deps.session();
    return this.deps.lane.inOrder(() =>
      guardedPageCall(session, () => session.evaluate(expression))
    );
  }

  /** The tab's log; reading it needs no live page, so a dialog does not stop it. */
  async log<T>(entries: (session: BrowserPanePageSession) => T[]): Promise<PaneLogRead<T>> {
    const session = this.deps.session();
    await racePageRead(session.refreshTitle());
    return { url: this.deps.shownUrl(session), title: session.title, entries: entries(session) };
  }
}
