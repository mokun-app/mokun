/**
 * The console / network logs of every tab. A collector is bound to its page
 * (over a CDP session of its own) the moment the page exists and lives until
 * the page closes, so a tab switch wipes nothing and a popup's first load is
 * recorded even while another tab is active. A frame on another site runs in
 * a process of its own that the page's session does not report: it gets a
 * session of its own for as long as that frame stays in its own process, and
 * feeds the same collector.
 */

import type { BrowserContext, CDPSession, Frame, Page } from "playwright";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { BrowserPaneDiagnostics } from "./browser-pane-diagnostics.js";
import {
  type BrowserPaneLogEntry,
  type BrowserPaneNetworkEntry
} from "./browser-pane-log-entries.js";
import type { BrowserPanePageErrors } from "./browser-pane-types.js";

interface TabLog {
  collector: BrowserPaneDiagnostics;
  /** Sessions of the frames that run in a process of their own. */
  frames: Map<Frame, CDPSession>;
  /** Frames whose session is being opened, so one navigation opens one. */
  opening: Set<Frame>;
}

/** The origin a subframe's entries are named by. */
function frameOrigin(frame: Frame): string | undefined {
  try {
    const url = new URL(frame.url());
    return url.origin === "null" ? url.protocol : url.origin;
  } catch (error) {
    noteSuppressedError("browser-pane-tab-logs.origin", error, "probe");
    return undefined;
  }
}

export class BrowserPaneTabLogs {
  private readonly tabs = new WeakMap<Page, TabLog>();

  constructor(
    private readonly context: BrowserContext,
    /** A tab's log changed. */
    private readonly onChange?: () => void
  ) {}

  /** Start collecting for `page` (once); stops with the page. */
  track(page: Page): void {
    if (this.tabs.has(page)) return;
    const tab: TabLog = {
      collector: new BrowserPaneDiagnostics(this.onChange),
      frames: new Map(),
      opening: new Set()
    };
    this.tabs.set(page, tab);
    page.once("close", () => this.release(page));
    page.on("framenavigated", (frame) => {
      if (frame !== page.mainFrame()) void this.openFrame(page, tab, frame);
    });
    page.on("framedetached", (frame) => this.closeFrame(tab, frame));
    void this.context
      .newCDPSession(page)
      .then(async (cdp) => {
        if (page.isClosed()) {
          await cdp.detach();
          return;
        }
        await tab.collector.attach(cdp);
        for (const frame of page.frames()) {
          if (frame !== page.mainFrame()) void this.openFrame(page, tab, frame);
        }
      })
      .catch((error: unknown) => {
        noteSuppressedError("browser-pane-tab-logs.track", error, "probe");
      });
  }

  console(page: Page): BrowserPaneLogEntry[] {
    return this.tabs.get(page)?.collector.console() ?? [];
  }

  network(page: Page): BrowserPaneNetworkEntry[] {
    return this.tabs.get(page)?.collector.networkLog() ?? [];
  }

  /** The collector of `page`, for reads that need its row numbers and revision. */
  collector(page: Page): BrowserPaneDiagnostics | undefined {
    return this.tabs.get(page)?.collector;
  }

  /** What `page` threw uncaught after this call (read the answer with `report`). */
  watchErrors(page: Page): { report: () => BrowserPanePageErrors | undefined } {
    const collector = this.tabs.get(page)?.collector;
    const mark = collector?.exceptionCount ?? 0;
    return { report: () => collector?.exceptionsSince(mark) };
  }

  /** The tab closed or its renderer died: its sessions are gone with it. */
  release(page: Page): void {
    const tab = this.tabs.get(page);
    tab?.frames.clear();
    tab?.collector.release();
  }

  /** Bind `frame` when it runs in a process of its own; a frame of the page's process is already reported by the page's session. */
  private async openFrame(page: Page, tab: TabLog, frame: Frame): Promise<void> {
    if (tab.frames.has(frame) || tab.opening.has(frame)) return;
    tab.opening.add(frame);
    try {
      const cdp = await this.context.newCDPSession(frame).catch((error: unknown) => {
        noteSuppressedError("browser-pane-tab-logs.frame-session", error, "probe");
        return undefined;
      });
      if (!cdp) return;
      if (page.isClosed() || frame.isDetached()) {
        await cdp.detach();
        return;
      }
      tab.frames.set(frame, cdp);
      cdp.once("close", () => {
        if (tab.frames.get(frame) !== cdp) return;
        tab.frames.delete(frame);
        tab.collector.detachFrame(cdp);
        if (!frame.isDetached()) void this.openFrame(page, tab, frame);
      });
      await tab.collector.attachFrame(cdp, () => frameOrigin(frame));
    } catch (error) {
      noteSuppressedError("browser-pane-tab-logs.frame", error, "probe");
    } finally {
      tab.opening.delete(frame);
    }
  }

  private closeFrame(tab: TabLog, frame: Frame): void {
    const cdp = tab.frames.get(frame);
    if (!cdp) return;
    tab.frames.delete(frame);
    tab.collector.detachFrame(cdp);
  }
}
