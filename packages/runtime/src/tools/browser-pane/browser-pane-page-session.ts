/**
 * The live engine behind a browser pane: one headless Chromium, one context
 * (cookies from the runtime's jar — `browser-pane-cookie-jar.ts` —, ad-filtered —
 * `browser-pane-ad-block.ts`), its pages as
 * TABS, one of them ACTIVE. New tabs (the
 * user's, popups, `target=_blank`) become the active tab; when the active tab
 * closes the session falls back to its opener, else the neighbouring tab.
 * Tracks url / title / loading / history and runs the CDP screencast for the
 * active tab while the pane is visible. The agent always acts on the active tab.
 */

import type { Browser, CDPSession, Page } from "playwright";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
export { clampBrowserPaneDisplay, type BrowserPaneDisplay } from "./browser-pane-display.js";
import type { BrowserPaneNetworkGuard } from "./browser-pane-network-guard.js";
import type { BrowserPaneEngine, BrowserPaneEngineSession } from "./browser-pane-engine.js";
import type { BrowserPaneDisplay } from "./browser-pane-display.js";
import { BrowserPaneLoadErrors } from "./browser-pane-load-errors.js";
import { installPagePrompts } from "./browser-pane-page-prompts.js";
import type { BrowserPaneCookieJar } from "./browser-pane-cookie-jar.js";
import type {
  BrowserPaneEmulationStatus,
  BrowserPanePageErrors,
  BrowserPaneTab,
  BrowserPaneViewport
} from "./browser-pane-types.js";
import { BrowserPaneActiveView } from "./browser-pane-active-view.js";
import { BrowserPaneOpenTabs } from "./browser-pane-open-tabs.js";
import { type BrowserPaneDiagnostics } from "./browser-pane-diagnostics.js";
import type { BrowserPaneEvaluateResult } from "./browser-pane-evaluate.js";
import {
  type BrowserPaneLogEntry,
  type BrowserPaneNetworkEntry
} from "./browser-pane-log-entries.js";
import {
  BrowserPanePrompts,
  untilPageBlocks,
  type BrowserPanePageWork
} from "./browser-pane-prompts.js";
import type { PickScope } from "./browser-pane-pick.js";
import type { BrowserPaneCapturedFrame } from "./browser-pane-screencast.js";

export interface BrowserPanePageSessionCallbacks {
  /** url / title / loading / history changed. */
  onChange(): void;
  onFrame(frame: BrowserPaneCapturedFrame): void;
  /** A tab's listeners are being attached (once per tab). */
  onPage(page: Page): void;
  /** The browser died or its last page closed — the host drops the session. */
  onClosed(): void;
}

/** A dropdown click this soon after the user's own input is theirs (agent clicks open nothing). */
const USER_INPUT_WINDOW_MS = 1_500;

export class BrowserPanePageSession {
  /** The tab in view: what is read and set on it. */
  private readonly view: BrowserPaneActiveView;
  /** Every open tab: its listeners, logs, and the switches between them. */
  private readonly openTabs: BrowserPaneOpenTabs;
  private closed = false;
  /** Failed main-frame navigations per tab, until a page commits. */
  readonly loadErrors = new BrowserPaneLoadErrors();
  /** What pages ask of the browser's own UI (dialogs, passkeys, dropdowns, files). */
  readonly prompts: BrowserPanePrompts;
  /** Last user input from the pane (ms) — dropdowns open only for the user. */
  private userInputAt = 0;
  private readonly browser: Browser;

  private constructor(
    engine: BrowserPaneEngine,
    private readonly opened: BrowserPaneEngineSession,
    first: Page,
    display: BrowserPaneDisplay,
    private readonly callbacks: BrowserPanePageSessionCallbacks
  ) {
    const { browser, context } = opened;
    this.browser = browser;
    this.view = new BrowserPaneActiveView(
      {
        engine,
        browser,
        context,
        display,
        onFrame: (frame) => callbacks.onFrame(frame),
        onChange: () => callbacks.onChange(),
        isCrashed: (page) => this.openTabs.isCrashed(page),
        isBlocked: (page) => Boolean(this.prompts.blocking(page)),
        onTitle: (page, title) => this.openTabs.noteTitle(page, title)
      },
      first
    );
    this.prompts = new BrowserPanePrompts(() => callbacks.onChange());
    this.openTabs = new BrowserPaneOpenTabs({
      context,
      view: this.view,
      prompts: this.prompts,
      loadErrors: this.loadErrors,
      borrowsTabs: engine.capabilities.borrowsTabs,
      isClosed: () => this.closed,
      onPage: (page) => callbacks.onPage(page),
      onChange: () => callbacks.onChange(),
      onGone: () => this.handleGone()
    });
  }

  /** Opens the engine's browser and adopts its first tab (a tab the browser already holds, else a new one). */
  static async launch(
    engine: BrowserPaneEngine,
    display: BrowserPaneDisplay,
    callbacks: BrowserPanePageSessionCallbacks,
    options: { cookies?: BrowserPaneCookieJar; guard?: BrowserPaneNetworkGuard } = {}
  ): Promise<BrowserPanePageSession> {
    const opened = await engine.open(display, options);
    const { context } = opened;
    try {
      const [existing, ...others] = opened.pages;
      const page = existing ?? (await context.newPage());
      const session = new BrowserPanePageSession(engine, opened, page, display, callbacks);
      // A connection that was lent no tab starts on a blank one of its own (first still the connect page).
      if (!existing || !/^(?:https?|file):/i.test(page.url())) session.openTabs.markOwn(page);
      if (engine.capabilities.drawsPageUi) {
        await installPagePrompts(context, session.prompts, {
          userInputRecent: () => Date.now() - session.userInputAt < USER_INPUT_WINDOW_MS
        });
      }
      session.browser.on("disconnected", () => session.handleGone());
      context.on("page", (popup) => {
        session.openTabs.track(popup);
        void session.adopt(popup);
      });
      for (const other of others) {
        session.openTabs.track(other);
        await session.openTabs.register(other);
      }
      session.openTabs.track(page);
      await session.adopt(page);
      return session;
    } catch (error) {
      await opened.close().catch((closeError: unknown) => {
        console.warn(
          `[browser-pane] closing after failed setup: ${unknownErrorMessage(closeError)}`
        );
      });
      throw error;
    }
  }

  get isClosed(): boolean {
    return this.closed;
  }

  get page(): Page {
    return this.view.page;
  }

  get url(): string {
    return this.view.url;
  }

  set url(url: string) {
    this.view.url = url;
  }

  get title(): string {
    return this.view.title;
  }

  get loading(): boolean {
    return this.view.loading;
  }

  set loading(loading: boolean) {
    this.view.loading = loading;
  }

  get canGoBack(): boolean {
    return this.view.canGoBack;
  }

  get canGoForward(): boolean {
    return this.view.canGoForward;
  }

  /** The user just clicked or typed in the pane. */
  noteUserInput(): void {
    this.userInputAt = Date.now();
  }

  /** How the active tab is shown instead of following the pane; undefined = it follows. */
  get emulation(): BrowserPaneEmulationStatus | undefined {
    return this.view.emulation;
  }

  /** The CSS-px viewport the active tab renders at: the emulated size, else the pane's, divided by the page zoom. */
  get viewport(): BrowserPaneViewport {
    return this.view.viewport;
  }

  /** The active tab's page zoom factor (1 = 100 %). */
  get zoom(): number {
    return this.view.zoom;
  }

  /** Zoom the active tab (`zoomedViewport`); input, frames and screenshots follow in the zoomed CSS px. */
  setZoom(factor: number): Promise<void> {
    return this.view.setZoom(factor);
  }

  /** Show the active tab as `status` (undefined = back to the pane's size and the browser's scheme). */
  setEmulation(status: BrowserPaneEmulationStatus | undefined): Promise<void> {
    return this.view.setEmulation(status);
  }

  /** The active tab's DevTools session while it renders as a touch device, which Playwright's own captures would undo. */
  get deviceCdp(): CDPSession | undefined {
    return this.view.deviceCdp;
  }

  /** Playwright's own captures undo a mobile or zoom override: put it back. */
  restoreEmulation(): Promise<void> {
    return this.view.restoreEmulation();
  }

  get screencastRunning(): boolean {
    return this.view.screencastRunning;
  }

  markLoading(): void {
    this.view.markLoading();
  }

  setVisible(visible: boolean): Promise<void> {
    return this.view.setVisible(visible);
  }

  setDisplay(display: BrowserPaneDisplay): Promise<void> {
    return this.view.setDisplay(display);
  }

  /** `work` on the active tab, let go once the tab opens a dialog, time runs out or `signal` aborts (`untilPageBlocks`). */
  untilBlocked<T>(
    work: Promise<T>,
    options: { timeoutMs?: number; signal?: AbortSignal } = {}
  ): Promise<BrowserPanePageWork<T>> {
    return untilPageBlocks(this.prompts, this.page, work, options.timeoutMs, options.signal);
  }

  /** A client read the latest frame. */
  ackFrame(): void {
    this.view.ackFrame();
  }

  // ── element picking (active tab) ──────────────────────────────────────────

  /** What element picking runs on; none until the page is ready. */
  get pickScope(): PickScope | undefined {
    return this.view.pickScope;
  }

  // ── diagnostics (active tab) ──────────────────────────────────────────────

  /** The console / network collector of tab `id` (the active tab when none) and that tab's id. */
  logsOf(id?: string): { tabId: string; logs: BrowserPaneDiagnostics } | undefined {
    return this.openTabs.logsOf(id);
  }

  consoleEntries(): BrowserPaneLogEntry[] {
    return this.openTabs.consoleEntries();
  }

  networkEntries(): BrowserPaneNetworkEntry[] {
    return this.openTabs.networkEntries();
  }

  /** What the active tab throws uncaught from now on (see `BrowserPaneTabLogs.watchErrors`). */
  watchPageErrors(): { report: () => BrowserPanePageErrors | undefined } {
    return this.openTabs.watchPageErrors();
  }

  evaluate(expression: string): Promise<BrowserPaneEvaluateResult> {
    return this.view.evaluate(expression);
  }

  refreshHistory(): Promise<void> {
    return this.view.refreshHistory();
  }

  refreshTitle(): Promise<void> {
    return this.view.refreshTitle();
  }

  /** The active tab's renderer died. */
  get activeCrashed(): boolean {
    return this.openTabs.isCrashed(this.page);
  }

  /** Open tabs in order; the active one is marked. */
  tabs(): BrowserPaneTab[] {
    return this.openTabs.list();
  }

  /** A new blank tab, made active. */
  openTab(): Promise<void> {
    return this.openTabs.open();
  }

  /** The active tab is one the user lent: Mokun did not open it. */
  get activeIsBorrowed(): boolean {
    return this.openTabs.activeIsBorrowed;
  }

  /** The user lent at least one of the open tabs. */
  get holdsBorrowedTab(): boolean {
    return this.openTabs.holdsBorrowedTab;
  }

  /** False when no open tab has `id`. */
  selectTab(id: string): Promise<boolean> {
    return this.openTabs.select(id);
  }

  /** False when no open tab has `id`. Closing the last tab ends the session. */
  closeTab(id: string): Promise<boolean> {
    return this.openTabs.close(id);
  }

  /** Make `page` the active tab: listeners, CDP session, screencast. Switches run in order; the last request wins. */
  adopt(page: Page): Promise<void> {
    return this.openTabs.adopt(page);
  }

  /** Resolves once every requested tab switch has run. */
  whenAdopted(): Promise<void> {
    return this.openTabs.whenAdopted();
  }

  /** Swap the crashed active tab for a fresh page; the address to open in it. */
  replaceCrashedActive(): Promise<string> {
    return this.openTabs.replaceCrashedActive();
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.openTabs.releaseLogs();
    await this.view.detachScreencast();
    this.prompts.clear();
    await this.opened.close().catch((error: unknown) => {
      console.warn(`[browser-pane] closing browser failed: ${unknownErrorMessage(error)}`);
    });
  }

  private handleGone(): void {
    if (this.closed) return;
    this.closed = true;
    this.view.releaseScreencast();
    this.openTabs.releaseLogs();
    this.prompts.clear();
    // The last tab closing leaves the context alive: its sign-ins still flow back.
    void this.opened.close().catch((error: unknown) => {
      console.debug(`[browser-pane] browser already gone: ${unknownErrorMessage(error)}`);
    });
    this.callbacks.onClosed();
  }
}
