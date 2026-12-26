/**
 * The active tab of a pane session, as the rest of the pane reads and sets it:
 * address and title, size and appearance, visibility, element picking, the
 * diagnostics and `evaluate`. Which tabs exist and which one is active is
 * `browser-pane-page-session.ts`.
 */

import type { Browser, BrowserContext, CDPSession, Page } from "playwright";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import type { BrowserPaneEngine, BrowserPaneEngineSession } from "./browser-pane-engine.js";
import type { BrowserPaneDisplay } from "./browser-pane-display.js";
import { BrowserPaneTabLogs } from "./browser-pane-tab-logs.js";
import { type BrowserPaneDiagnostics } from "./browser-pane-diagnostics.js";
import { evaluateInPage, type BrowserPaneEvaluateResult } from "./browser-pane-evaluate.js";
import {
  type BrowserPaneLogEntry,
  type BrowserPaneNetworkEntry
} from "./browser-pane-log-entries.js";
import { BrowserPaneTabBook } from "./browser-pane-tab-book.js";
import { racePageRead, readHistoryFlags } from "./browser-pane-page-state.js";
import {
  BrowserPanePrompts,
  untilPageBlocks,
  type BrowserPanePageWork
} from "./browser-pane-prompts.js";
import type { PickScope } from "./browser-pane-pick.js";
import type { BrowserPaneCapturedFrame } from "./browser-pane-screencast.js";
import { BrowserPaneActiveScreencast } from "./browser-pane-active-screencast.js";
import { BrowserPaneTabSizing } from "./browser-pane-tab-sizing.js";
import type {
  BrowserPaneEmulationStatus,
  BrowserPanePageErrors,
  BrowserPaneViewport
} from "./browser-pane-types.js";

export interface BrowserPanePageSessionCallbacks {
  /** url / title / loading / history changed. */
  onChange(): void;
  onFrame(frame: BrowserPaneCapturedFrame): void;
  /** A tab's listeners are being attached (once per tab). */
  onPage(page: Page): void;
  /** The browser died or its last page closed — the host drops the session. */
  onClosed(): void;
}

export abstract class BrowserPaneActiveTab {
  url = "about:blank";
  title = "";
  loading = false;
  canGoBack = false;
  canGoForward = false;

  protected active: Page;
  protected cdp: CDPSession | undefined;
  protected readonly screencast: BrowserPaneActiveScreencast;
  protected readonly sizing: BrowserPaneTabSizing;
  /** Console / network log of every tab, bound to the tab from its creation. */
  protected readonly tabLogs: BrowserPaneTabLogs;
  /** Tabs whose renderer died; `replaceCrashedActive` swaps one for a fresh page. */
  protected readonly crashed = new WeakSet<Page>();
  protected readonly book = new BrowserPaneTabBook();
  protected readonly tabTitles = new WeakMap<Page, string>();
  /** What pages ask of the browser's own UI (dialogs, passkeys, dropdowns, files). */
  readonly prompts: BrowserPanePrompts;
  /** Last user input from the pane (ms) — dropdowns open only for the user. */
  protected userInputAt = 0;

  protected readonly browser: Browser;
  protected readonly context: BrowserContext;

  protected constructor(
    protected readonly engine: BrowserPaneEngine,
    opened: BrowserPaneEngineSession,
    first: Page,
    display: BrowserPaneDisplay,
    protected readonly callbacks: BrowserPanePageSessionCallbacks
  ) {
    this.browser = opened.browser;
    this.context = opened.context;
    this.active = first;
    this.sizing = new BrowserPaneTabSizing(engine, this.browser, display, () => ({
      page: this.active,
      cdp: this.cdp
    }));
    this.screencast = new BrowserPaneActiveScreencast(
      (frame) => callbacks.onFrame(frame),
      () => this.sizing.maxFrameSize()
    );
    this.prompts = new BrowserPanePrompts(() => callbacks.onChange());
    this.tabLogs = new BrowserPaneTabLogs(this.context, () => callbacks.onChange());
  }

  get page(): Page {
    return this.active;
  }

  /** The user just clicked or typed in the pane. */
  noteUserInput(): void {
    this.userInputAt = Date.now();
  }

  /** How the active tab is shown instead of following the pane; undefined = it follows. */
  get emulation(): BrowserPaneEmulationStatus | undefined {
    return this.sizing.emulationOf(this.active);
  }

  /** The CSS-px viewport the active tab renders at: the emulated size, else the pane's, divided by the page zoom. */
  get viewport(): BrowserPaneViewport {
    return this.sizing.viewportOf(this.active);
  }

  /** The active tab's page zoom factor (1 = 100 %). */
  get zoom(): number {
    return this.sizing.zoomOf(this.active);
  }

  /** Zoom the active tab (`zoomedViewport`); input, frames and screenshots follow in the zoomed CSS px. */
  async setZoom(factor: number): Promise<void> {
    await this.sizing.setZoom(factor);
    this.callbacks.onChange();
  }

  /** Show the active tab as `status` (undefined = back to the pane's size and the browser's scheme). */
  async setEmulation(status: BrowserPaneEmulationStatus | undefined): Promise<void> {
    await this.sizing.setEmulation(status);
    this.callbacks.onChange();
  }

  /** The active tab's DevTools session while it renders as a touch device, which Playwright's own captures would undo. */
  get deviceCdp(): CDPSession | undefined {
    return this.sizing.deviceCdp;
  }

  /** Playwright's own captures undo a mobile or zoom override: put it back. */
  async restoreEmulation(): Promise<void> {
    await this.sizing.restore();
  }

  get screencastRunning(): boolean {
    return this.screencast.isRunning;
  }

  markLoading(): void {
    this.loading = true;
    this.callbacks.onChange();
  }

  async setVisible(visible: boolean): Promise<void> {
    await this.screencast.setVisible(visible);
  }

  async setDisplay(display: BrowserPaneDisplay): Promise<void> {
    this.sizing.setDisplay(display);
    await this.sizing.apply(this.active);
    await this.screencast.restart();
  }

  /** `work` on the active tab, let go once the tab opens a dialog, time runs out or `signal` aborts (`untilPageBlocks`). */
  untilBlocked<T>(
    work: Promise<T>,
    options: { timeoutMs?: number; signal?: AbortSignal } = {}
  ): Promise<BrowserPanePageWork<T>> {
    return untilPageBlocks(this.prompts, this.active, work, options.timeoutMs, options.signal);
  }

  /** A client read the latest frame. */
  ackFrame(): void {
    this.screencast.ack();
  }

  // ── element picking (active tab) ──────────────────────────────────────────

  /** What element picking runs on; none until the page is ready. */
  get pickScope(): PickScope | undefined {
    return this.cdp && { cdp: this.cdp, page: this.active, context: this.context };
  }

  // ── diagnostics (active tab) ──────────────────────────────────────────────

  /** The console / network collector of tab `id` (the active tab when none) and that tab's id. */
  logsOf(id?: string): { tabId: string; logs: BrowserPaneDiagnostics } | undefined {
    const page = id === undefined ? this.active : this.book.byId(id);
    const logs = page && this.tabLogs.collector(page);
    return page && logs ? { tabId: this.book.idOf(page), logs } : undefined;
  }

  consoleEntries(): BrowserPaneLogEntry[] {
    return this.tabLogs.console(this.active);
  }

  networkEntries(): BrowserPaneNetworkEntry[] {
    return this.tabLogs.network(this.active);
  }

  /** What the active tab throws uncaught from now on (see `BrowserPaneTabLogs.watchErrors`). */
  watchPageErrors(): { report: () => BrowserPanePageErrors | undefined } {
    return this.tabLogs.watchErrors(this.active);
  }

  async evaluate(expression: string): Promise<BrowserPaneEvaluateResult> {
    if (!this.cdp) throw new Error("The page is not ready yet.");
    return evaluateInPage(this.cdp, expression);
  }

  async refreshHistory(): Promise<void> {
    if (!this.cdp) return;
    const history = await racePageRead(readHistoryFlags(this.cdp));
    if (history) ({ canGoBack: this.canGoBack, canGoForward: this.canGoForward } = history);
  }

  async refreshTitle(): Promise<void> {
    const page = this.active;
    // A dialog or a dead renderer never answers; the title stays as it was.
    if (this.crashed.has(page) || this.prompts.blocking(page)) return;
    try {
      const title = await racePageRead(page.title());
      if (title === undefined) return;
      this.tabTitles.set(page, title);
      if (page === this.active) this.title = title;
    } catch (error) {
      // Mid-navigation the execution context is gone; the next event refreshes it.
      console.debug(`[browser-pane] title read skipped: ${unknownErrorMessage(error)}`);
    }
  }

  /** The active tab's renderer died. */
  get activeCrashed(): boolean {
    return this.crashed.has(this.active);
  }
}
