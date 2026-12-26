/**
 * What only the agent's tools do on the active tab: gestures, waits, reads and
 * the tab's diagnostics. A gesture runs through the pane's action runner, a read
 * counts as the agent acting. `BrowserPaneHost.agent` holds it; tabs and
 * navigation stay on the host, which the user's pane drives too.
 */

import type { Page } from "playwright";
import {
  clickTarget,
  pressKey,
  scrollPage,
  typeIntoTarget,
  waitOnPage,
  type PaneActionOutcome,
  type PaneSnapshotOptions
} from "./browser-pane-actions.js";
import type { BrowserPaneAgentActivity } from "./browser-pane-activity.js";
import { BrowserPaneAgentReads } from "./browser-pane-agent-reads.js";
import type { BrowserPaneEvaluateResult } from "./browser-pane-evaluate.js";
import type { PaneLogRead, PaneScreenshot } from "./browser-pane-host-state.js";
import type { BrowserPaneInputLane } from "./browser-pane-input-lane.js";
import type { BrowserPaneLogEntry, BrowserPaneNetworkEntry } from "./browser-pane-log-entries.js";
import type { BrowserPanePageSession } from "./browser-pane-page-session.js";
import type {
  BrowserPaneActionResult,
  BrowserPaneClickOptions,
  BrowserPaneTarget
} from "./browser-pane-types.js";
import { waitBudgetMs } from "./browser-pane-wait.js";
import type { BrowserPaneZoomOptions } from "./browser-pane-zoom.js";

/** What the pane lends the agent's operations. */
export interface BrowserPaneAgentSurfaceHost {
  /** Run one gesture on the active tab as the agent's action. */
  act(
    run: (page: Page, session: BrowserPanePageSession) => Promise<PaneActionOutcome>,
    budgetMs?: number
  ): Promise<BrowserPaneActionResult>;
  /** The live session; throws when no page is open. */
  session(): BrowserPanePageSession;
  shownUrl(session: BrowserPanePageSession): string;
  /** The agent's action order, shared with the gestures `act` runs. */
  lane: BrowserPaneInputLane;
  /** Whether the agent is acting; reads count towards it. */
  activity: BrowserPaneAgentActivity;
}

export class BrowserPaneAgentSurface {
  private readonly reads: BrowserPaneAgentReads;

  constructor(private readonly host: BrowserPaneAgentSurfaceHost) {
    this.reads = new BrowserPaneAgentReads(host);
  }

  // ── agent actions ─────────────────────────────────────────────────────────

  snapshot(
    options: PaneSnapshotOptions = {}
  ): Promise<{ url: string; title: string; snapshot: string }> {
    return this.host.activity.track(() => this.reads.snapshot(options));
  }

  click(
    target: BrowserPaneTarget,
    options?: BrowserPaneClickOptions
  ): Promise<BrowserPaneActionResult> {
    return this.host.act((page, session) => clickTarget(page, target, session.viewport, options));
  }

  type(
    target: BrowserPaneTarget | undefined,
    text: string,
    options: { submit?: boolean; clear?: boolean } = {}
  ): Promise<BrowserPaneActionResult> {
    return this.host.act((page, { viewport }) =>
      typeIntoTarget(page, target, text, options, viewport)
    );
  }

  press(key: string): Promise<BrowserPaneActionResult> {
    return this.host.act((page) => pressKey(page, key));
  }

  scroll(options: {
    deltaY?: number;
    target?: BrowserPaneTarget;
  }): Promise<BrowserPaneActionResult> {
    return this.host.act((page, session) => scrollPage(page, options, session.viewport));
  }

  readText(
    options: { maxChars?: number } = {}
  ): Promise<{ url: string; title: string; text: string; truncated: boolean }> {
    return this.host.activity.track(() => this.reads.text(options.maxChars));
  }

  /** CSS-px sized, like the coordinates the agent clicks with (the page renders at 2×). */
  screenshot(zoom?: BrowserPaneZoomOptions): Promise<PaneScreenshot> {
    return this.host.activity.track(() => this.reads.screenshot(zoom));
  }

  waitFor(options: { text?: string; ms?: number }): Promise<BrowserPaneActionResult> {
    return this.host.act((page) => waitOnPage(page, options), waitBudgetMs(options));
  }

  // ── diagnostics (active tab) ──────────────────────────────────────────────

  consoleLog(): Promise<PaneLogRead<BrowserPaneLogEntry>> {
    return this.host.activity.track(() => this.reads.log((session) => session.consoleEntries()));
  }

  networkLog(): Promise<PaneLogRead<BrowserPaneNetworkEntry>> {
    return this.host.activity.track(() => this.reads.log((session) => session.networkEntries()));
  }

  evaluate(expression: string): Promise<BrowserPaneEvaluateResult> {
    return this.host.activity.track(() => this.reads.evaluate(expression));
  }
}
