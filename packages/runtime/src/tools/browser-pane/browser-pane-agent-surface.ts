/**
 * What is done on the pane's pages, each call counted as the agent acting where
 * it is one: tabs, gestures, reads and the diagnostics of the active tab.
 * `BrowserPaneHost` extends it with the pane's lifecycle and the user's side.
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
import type { BrowserPaneAgentReads } from "./browser-pane-agent-reads.js";
import type { BrowserPaneEvaluateResult } from "./browser-pane-evaluate.js";
import type { PaneLogRead, PaneScreenshot } from "./browser-pane-host-state.js";
import type { BrowserPaneLogEntry, BrowserPaneNetworkEntry } from "./browser-pane-log-entries.js";
import type { BrowserPaneNavigateOptions } from "./browser-pane-navigation.js";
import type { BrowserPanePageSession } from "./browser-pane-page-session.js";
import type { BrowserPaneTabs } from "./browser-pane-tabs.js";
import type {
  BrowserPaneActionResult,
  BrowserPaneActor,
  BrowserPaneClickOptions,
  BrowserPaneTarget
} from "./browser-pane-types.js";
import { waitBudgetMs } from "./browser-pane-wait.js";
import type { BrowserPaneZoomOptions } from "./browser-pane-zoom.js";

export abstract class BrowserPaneAgentSurface {
  protected abstract readonly tabs: BrowserPaneTabs;
  protected abstract readonly reads: BrowserPaneAgentReads;
  protected abstract readonly activity: BrowserPaneAgentActivity;

  /** Run one gesture on the active tab as the agent's action. */
  protected abstract act(
    run: (page: Page, session: BrowserPanePageSession) => Promise<PaneActionOutcome>,
    budgetMs?: number
  ): Promise<BrowserPaneActionResult>;

  // ── tabs (the agent acts on the active one) ───────────────────────────────

  /** A new tab, made active; opens `url` when given (the first tab launches the browser). */
  newTab(
    url: string | undefined,
    actor: BrowserPaneActor,
    options: BrowserPaneNavigateOptions = {}
  ): Promise<BrowserPaneActionResult> {
    return this.tabs.open(url, actor, options);
  }

  selectTab(id: string, actor: BrowserPaneActor): Promise<BrowserPaneActionResult> {
    return this.tabs.select(id, actor, "select");
  }

  closeTab(id: string, actor: BrowserPaneActor): Promise<BrowserPaneActionResult> {
    return this.tabs.select(id, actor, "close");
  }

  // ── agent actions ─────────────────────────────────────────────────────────

  snapshot(
    options: PaneSnapshotOptions = {}
  ): Promise<{ url: string; title: string; snapshot: string }> {
    return this.activity.track(() => this.reads.snapshot(options));
  }

  click(
    target: BrowserPaneTarget,
    options?: BrowserPaneClickOptions
  ): Promise<BrowserPaneActionResult> {
    return this.act((page, session) => clickTarget(page, target, session.viewport, options));
  }

  type(
    target: BrowserPaneTarget | undefined,
    text: string,
    options: { submit?: boolean; clear?: boolean } = {}
  ): Promise<BrowserPaneActionResult> {
    return this.act((page, { viewport }) => typeIntoTarget(page, target, text, options, viewport));
  }

  press(key: string): Promise<BrowserPaneActionResult> {
    return this.act((page) => pressKey(page, key));
  }

  scroll(options: {
    deltaY?: number;
    target?: BrowserPaneTarget;
  }): Promise<BrowserPaneActionResult> {
    return this.act((page, session) => scrollPage(page, options, session.viewport));
  }

  readText(
    options: { maxChars?: number } = {}
  ): Promise<{ url: string; title: string; text: string; truncated: boolean }> {
    return this.activity.track(() => this.reads.text(options.maxChars));
  }

  /** CSS-px sized, like the coordinates the agent clicks with (the page renders at 2×). */
  screenshot(zoom?: BrowserPaneZoomOptions): Promise<PaneScreenshot> {
    return this.activity.track(() => this.reads.screenshot(zoom));
  }

  waitFor(options: { text?: string; ms?: number }): Promise<BrowserPaneActionResult> {
    return this.act((page) => waitOnPage(page, options), waitBudgetMs(options));
  }

  // ── diagnostics (active tab) ──────────────────────────────────────────────

  consoleLog(): Promise<PaneLogRead<BrowserPaneLogEntry>> {
    return this.activity.track(() => this.reads.log((session) => session.consoleEntries()));
  }

  networkLog(): Promise<PaneLogRead<BrowserPaneNetworkEntry>> {
    return this.activity.track(() => this.reads.log((session) => session.networkEntries()));
  }

  evaluate(expression: string): Promise<BrowserPaneEvaluateResult> {
    return this.activity.track(() => this.reads.evaluate(expression));
  }
}
