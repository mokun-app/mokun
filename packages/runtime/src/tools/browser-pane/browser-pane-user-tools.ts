/**
 * The pane's own controls for the user, beside the agent's tool: element
 * picking, stop loading, find in page, page zoom, address suggestions, an
 * area reference and the DevTools drawer's log. Each one
 * works on the live session's active tab; a control that touches the page
 * runs in the user's input order (`BrowserPaneInputLane`) and lets go of a page
 * that waits on a dialog.
 */

import { noteSuppressedError } from "../../utils/unknown-error.js";
import { conciseError, paneDeadlineMs } from "./browser-pane-actions.js";
import {
  formatAreaReference,
  readAreaText,
  type AreaReference
} from "./browser-pane-area-reference.js";
import { devtoolsAnswer, type DevtoolsAnswer, type DevtoolsRead } from "./browser-pane-devtools.js";
import {
  findInPage,
  type BrowserPaneFindDirection,
  type BrowserPaneFindInPageResult
} from "./browser-pane-find-in-page.js";
import {
  describePaneElement,
  screenshotActiveTab,
  type PaneScreenshot
} from "./browser-pane-host-state.js";
import type { BrowserPaneInputLane } from "./browser-pane-input-lane.js";
import { logRowReferenceOf, type LogRowReferenceResult } from "./browser-pane-log-reference.js";
import { capturePaneSide, type PaneCapture } from "./browser-pane-capture.js";
import { stopPageLoading } from "./browser-pane-page-cdp.js";
import type { BrowserPanePageSession } from "./browser-pane-page-session.js";
import type { BrowserPaneSuggestion, BrowserPaneVisits } from "./browser-pane-visits.js";
import type { BrowserPanePicker } from "./browser-pane-picker.js";
import type { BrowserPanePickResult, BrowserPaneRegion } from "./browser-pane-types.js";

/**
 * Smallest and largest page zoom factor (50 % to 300 %, the range of a
 * browser's zoom menu that keeps a pane-sized viewport above its minimum).
 * @provenance design
 */
export const BROWSER_PANE_ZOOM_MIN = 0.5;
// @provenance design
export const BROWSER_PANE_ZOOM_MAX = 3;

/**
 * Most address suggestions answered.
 * @provenance cap
 */
const SUGGESTIONS_MAX = 8;

const NO_PAGE_ERROR = "No page is open in the browser. Navigate to a URL first.";
const NOTHING_FOUND: BrowserPaneFindInPageResult = { count: 0, current: 0 };

export interface BrowserPaneAreaPick {
  ok: true;
  /** The area as captured (cut to the viewport), CSS px. */
  area: BrowserPaneRegion;
  screenshot: PaneScreenshot;
  reference: AreaReference;
}

export interface BrowserPaneUserToolsDeps {
  live(): BrowserPanePageSession | null;
  /** The user's input order. */
  lane: BrowserPaneInputLane;
  shownUrl(session: BrowserPanePageSession): string;
  visits: BrowserPaneVisits;
  picker: BrowserPanePicker;
  /** The pane is in use: keeps it from idle-closing. */
  arm(): void;
  /** The pane state changed. */
  notify(): void;
}

export class BrowserPaneUserTools {
  constructor(private readonly deps: BrowserPaneUserToolsDeps) {}

  /** Start / stop the user's element picking on the active tab. */
  setPicking(picking: boolean): Promise<{ ok: boolean; error?: string }> {
    // In the input order: a highlight still in flight never outlives the stop.
    return this.deps.lane.inOrder(async () => {
      const session = this.deps.live();
      if (picking && !session) return { ok: false, error: NO_PAGE_ERROR };
      if (picking) this.deps.picker.active = true;
      else await this.deps.picker.stop(session);
      this.deps.notify();
      return { ok: true };
    });
  }

  /** Pick the element at a viewport point (after queued moves) and end picking. */
  pickElementAt(x: number, y: number): Promise<BrowserPanePickResult> {
    return this.deps.lane.inOrder(async (): Promise<BrowserPanePickResult> => {
      const session = this.deps.live();
      if (!session) return { ok: false, error: NO_PAGE_ERROR };
      this.deps.arm();
      try {
        return await describePaneElement(
          session,
          (live) => this.deps.picker.pick(live, x, y),
          "There is no element at that point.",
          () => this.deps.shownUrl(session)
        );
      } finally {
        this.deps.notify();
      }
    });
  }

  /** Stop the active tab's load now (not queued behind input) and show the page as it stands. */
  async stop(): Promise<{ ok: boolean; error?: string }> {
    const session = this.deps.live();
    if (!session) return { ok: false, error: NO_PAGE_ERROR };
    try {
      await stopPageLoading(session.page);
    } catch (error) {
      return { ok: false, error: `Loading could not be stopped: ${conciseError(error)}` };
    }
    session.loading = false;
    session.url = session.page.url();
    await session.refreshTitle();
    await session.refreshHistory();
    this.deps.notify();
    return { ok: true };
  }

  findInPage(
    query: string,
    direction: BrowserPaneFindDirection
  ): Promise<BrowserPaneFindInPageResult> {
    return this.deps.lane.inOrder(async () => {
      const session = this.deps.live();
      if (!session || session.prompts.blocking(session.page)) return NOTHING_FOUND;
      try {
        const done = await session.untilBlocked(findInPage(session.page, query, direction), {
          timeoutMs: paneDeadlineMs("action")
        });
        return done.settled ? done.value : NOTHING_FOUND;
      } catch (error) {
        noteSuppressedError("browser-pane-user-tools.find", error, "probe");
        return NOTHING_FOUND;
      }
    });
  }

  /** Zoom the active tab to `level` (1 = 100 %), kept within the zoom range. */
  setZoom(level: number): Promise<{ ok: boolean; zoom?: number; error?: string }> {
    return this.deps.lane.inOrder(async () => {
      const session = this.deps.live();
      if (!session) return { ok: false, error: NO_PAGE_ERROR };
      if (!Number.isFinite(level)) return { ok: false, error: "level must be a number." };
      const factor =
        Math.round(Math.min(BROWSER_PANE_ZOOM_MAX, Math.max(BROWSER_PANE_ZOOM_MIN, level)) * 100) /
        100;
      try {
        await session.setZoom(factor);
      } catch (error) {
        return { ok: false, error: `The page could not be zoomed: ${conciseError(error)}` };
      }
      return { ok: true, zoom: factor };
    });
  }

  suggest(query: string): BrowserPaneSuggestion[] {
    return this.deps.visits.suggest(query, SUGGESTIONS_MAX);
  }

  /** The DevTools drawer's read of a tab's log (`browserPaneDevtools`). */
  devtools(input: DevtoolsRead): DevtoolsAnswer {
    const session = this.deps.live();
    return session ? devtoolsAnswer(session, input) : { ok: false, error: NO_PAGE_ERROR };
  }

  /** One console or network row as a composer reference (`browserPanePick` `row`). */
  logRowReference(input: {
    tabId?: string;
    list: "console" | "network";
    seq: number;
  }): LogRowReferenceResult {
    const session = this.deps.live();
    if (!session) return { ok: false, error: NO_PAGE_ERROR };
    return logRowReferenceOf(session, input, (live) => this.deps.shownUrl(live));
  }

  /**
   * The active tab's picture and style measurements, read without arming the
   * idle close; null when no page is open, a dialog blocks it or the read fails.
   */
  capturePage(): Promise<PaneCapture | null> {
    return this.deps.lane.inOrder(async () => {
      const session = this.deps.live();
      if (!session || session.prompts.blocking(session.page)) return null;
      try {
        const done = await session.untilBlocked(
          capturePaneSide(session, this.deps.shownUrl(session)),
          { timeoutMs: paneDeadlineMs("read") }
        );
        return done.settled ? done.value : null;
      } catch (error) {
        noteSuppressedError("browser-pane-user-tools.capture", error, "best-effort");
        return null;
      }
    });
  }

  /** The marked `area` (viewport CSS px) as a cropped screenshot and a Markdown reference. */
  pickArea(area: BrowserPaneRegion): Promise<BrowserPaneAreaPick | { ok: false; error: string }> {
    return this.deps.lane.inOrder(async () => {
      const session = this.deps.live();
      if (!session) return { ok: false as const, error: NO_PAGE_ERROR };
      const sides = [area.x, area.y, area.width, area.height];
      if (!sides.every(Number.isFinite) || area.width < 1 || area.height < 1) {
        return { ok: false as const, error: "The area needs x, y, width and height." };
      }
      try {
        const done = await session.untilBlocked(this.capture(session, area), {
          timeoutMs: paneDeadlineMs("read")
        });
        if (!done.settled) return { ok: false as const, error: "The page is waiting on a dialog." };
        return done.value;
      } catch (error) {
        return { ok: false as const, error: `The area could not be read: ${conciseError(error)}` };
      }
    });
  }

  private async capture(
    session: BrowserPanePageSession,
    area: BrowserPaneRegion
  ): Promise<BrowserPaneAreaPick> {
    const screenshot = await screenshotActiveTab(session, { region: area });
    const captured = screenshot.region ?? area;
    const text = await readAreaText(session.page, captured);
    await session.refreshTitle();
    const reference = formatAreaReference(
      captured,
      session.viewport,
      { url: this.deps.shownUrl(session), title: session.title },
      text
    );
    return { ok: true, area: captured, screenshot, reference };
  }
}
