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

import type { Browser, BrowserContext, CDPSession, Page } from "playwright";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
export { clampBrowserPaneDisplay, type BrowserPaneDisplay } from "./browser-pane-display.js";
import {
  applyColorScheme,
  applyDeviceOverride,
  clobbersDevice,
  zoomedViewport
} from "./browser-pane-emulation.js";
import type { BrowserPaneNetworkGuard } from "./browser-pane-network-guard.js";
import type { BrowserPaneEngine, BrowserPaneEngineSession } from "./browser-pane-engine.js";
import { readPageDisplay, type BrowserPaneDisplay } from "./browser-pane-display.js";
import { BrowserPaneTabLogs } from "./browser-pane-tab-logs.js";
import { type BrowserPaneDiagnostics } from "./browser-pane-diagnostics.js";
import { evaluateInPage, type BrowserPaneEvaluateResult } from "./browser-pane-evaluate.js";
import { redactBrowserPaneUrl } from "./browser-pane-url-redaction.js";
import {
  type BrowserPaneLogEntry,
  type BrowserPaneNetworkEntry
} from "./browser-pane-log-entries.js";
import { BrowserPaneTabBook } from "./browser-pane-tab-book.js";
import { BrowserPaneLoadErrors } from "./browser-pane-load-errors.js";
import { installPagePrompts, watchPagePrompts } from "./browser-pane-page-prompts.js";
import { racePageRead, readHistoryFlags } from "./browser-pane-page-state.js";
import {
  BrowserPanePrompts,
  untilPageBlocks,
  type BrowserPanePageWork
} from "./browser-pane-prompts.js";
import type { BrowserPaneCookieJar } from "./browser-pane-cookie-jar.js";
import type { PickScope } from "./browser-pane-pick.js";
import { BrowserPaneScreencast, type BrowserPaneCapturedFrame } from "./browser-pane-screencast.js";
import {
  BROWSER_PANE_MAX_VIEWPORT_SIDE,
  type BrowserPaneEmulationStatus,
  type BrowserPaneTab,
  type BrowserPanePageErrors,
  type BrowserPaneViewport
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

const WINDOW_SIZED_BY_BROWSER =
  "Your own browser sizes its pages with its window: zoom and device emulation are available only in the Mokun browser pane.";

/** A dropdown click this soon after the user's own input is theirs (agent clicks open nothing). */
const USER_INPUT_WINDOW_MS = 1_500;

export class BrowserPanePageSession {
  url = "about:blank";
  title = "";
  loading = false;
  canGoBack = false;
  canGoForward = false;

  private active: Page;
  private cdp: CDPSession | undefined;
  private screencast: BrowserPaneScreencast | undefined;
  /** Console / network log of every tab, bound to the tab from its creation. */
  private readonly tabLogs: BrowserPaneTabLogs;
  /** Tabs whose renderer died; `replaceCrashedActive` swaps one for a fresh page. */
  private readonly crashed = new WeakSet<Page>();
  private visible = false;
  private closed = false;
  private readonly book = new BrowserPaneTabBook();
  private readonly tabTitles = new WeakMap<Page, string>();
  /** Tabs shown as another device or color scheme (`browser-pane-emulation.ts`). */
  private readonly emulations = new WeakMap<Page, BrowserPaneEmulationStatus>();
  /** Page zoom factors of the tabs that are not at 100 %. */
  private readonly zooms = new WeakMap<Page, number>();
  /** Failed main-frame navigations per tab, until a page commits. */
  readonly loadErrors = new BrowserPaneLoadErrors();
  /** Tab switches run one after another; the page asked for last wins. */
  private adoptChain: Promise<void> = Promise.resolve();
  private wanted: Page | undefined;
  private readonly contextScaleFactor: number;
  /** What pages ask of the browser's own UI (dialogs, passkeys, dropdowns, files). */
  readonly prompts: BrowserPanePrompts;
  /** Last user input from the pane (ms) — dropdowns open only for the user. */
  private userInputAt = 0;

  private readonly browser: Browser;
  private readonly context: BrowserContext;

  private constructor(
    private readonly engine: BrowserPaneEngine,
    private readonly opened: BrowserPaneEngineSession,
    first: Page,
    private display: BrowserPaneDisplay,
    private readonly callbacks: BrowserPanePageSessionCallbacks
  ) {
    this.browser = opened.browser;
    this.context = opened.context;
    this.active = first;
    this.contextScaleFactor = display.deviceScaleFactor;
    this.prompts = new BrowserPanePrompts(() => callbacks.onChange());
    this.tabLogs = new BrowserPaneTabLogs(this.context, () => callbacks.onChange());
  }

  /** Opens the engine's browser and adopts its first tab (a tab the browser already holds, else a new one). */
  static async launch(
    engine: BrowserPaneEngine,
    display: BrowserPaneDisplay,
    callbacks: BrowserPanePageSessionCallbacks,
    options: { cookies?: BrowserPaneCookieJar; guard?: BrowserPaneNetworkGuard } = {}
  ): Promise<BrowserPanePageSession> {
    const opened = await engine.open(display, options);
    const { browser, context } = opened;
    try {
      const [existing, ...others] = opened.pages;
      const page = existing ?? (await context.newPage());
      const session = new BrowserPanePageSession(engine, opened, page, display, callbacks);
      // A connection that was lent no tab starts on a blank one of its own (first still the connect page).
      if (!existing || !/^(?:https?|file):/i.test(page.url())) session.book.markOwn(page);
      if (engine.capabilities.drawsPageUi) {
        await installPagePrompts(context, session.prompts, {
          userInputRecent: () => Date.now() - session.userInputAt < USER_INPUT_WINDOW_MS
        });
      }
      browser.on("disconnected", () => session.handleGone());
      context.on("page", (popup) => {
        session.tabLogs.track(popup);
        void session.adopt(popup);
      });
      for (const other of others) {
        session.tabLogs.track(other);
        await session.register(other);
      }
      session.tabLogs.track(page);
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

  get page(): Page {
    return this.active;
  }

  /** The user just clicked or typed in the pane. */
  noteUserInput(): void {
    this.userInputAt = Date.now();
  }

  get isClosed(): boolean {
    return this.closed;
  }

  /** How the active tab is shown instead of following the pane; undefined = it follows. */
  get emulation(): BrowserPaneEmulationStatus | undefined {
    return this.emulations.get(this.active);
  }

  /** The CSS-px viewport the active tab renders at: the emulated size, else the pane's, divided by the page zoom. */
  get viewport(): BrowserPaneViewport {
    const { device, width, height } = this.emulation ?? {};
    return zoomedViewport(
      device && width && height ? { width, height } : this.display.viewport,
      this.zoom
    );
  }

  /** The active tab's page zoom factor (1 = 100 %). */
  get zoom(): number {
    return this.zooms.get(this.active) ?? 1;
  }

  /** Zoom the active tab (`zoomedViewport`); input, frames and screenshots follow in the zoomed CSS px. */
  async setZoom(factor: number): Promise<void> {
    this.requireSizedViewport();
    const page = this.active;
    const previous = this.zooms.get(page);
    if (factor === 1) this.zooms.delete(page);
    else this.zooms.set(page, factor);
    try {
      await this.applyDisplay(page, true);
    } catch (error) {
      if (previous === undefined) this.zooms.delete(page);
      else this.zooms.set(page, previous);
      throw error;
    }
    this.callbacks.onChange();
  }

  /** Show the active tab as `status` (undefined = back to the pane's size and the browser's scheme). */
  async setEmulation(status: BrowserPaneEmulationStatus | undefined): Promise<void> {
    this.requireSizedViewport();
    const page = this.active;
    const previous = this.emulations.get(page);
    this.storeEmulation(page, status);
    try {
      await applyColorScheme(page, status?.colorScheme);
      await this.applyDisplay(page, true);
    } catch (error) {
      this.storeEmulation(page, previous);
      throw error;
    }
    this.callbacks.onChange();
  }

  private requireSizedViewport(): void {
    if (!this.engine.capabilities.sizesViewport) throw new Error(WINDOW_SIZED_BY_BROWSER);
  }

  private storeEmulation(page: Page, status: BrowserPaneEmulationStatus | undefined): void {
    if (status) this.emulations.set(page, status);
    else this.emulations.delete(page);
  }

  /** The active tab's DevTools session while it renders as a touch device, which Playwright's own captures would undo. */
  get deviceCdp(): CDPSession | undefined {
    return this.cdp && clobbersDevice(this.emulation) ? this.cdp : undefined;
  }

  /** Playwright's own captures undo a mobile or zoom override: put it back. */
  async restoreEmulation(): Promise<void> {
    if (!this.cdp || (!clobbersDevice(this.emulation) && this.zoom === 1)) return;
    await this.cdp.send("Emulation.clearDeviceMetricsOverride").catch((error: unknown) => {
      noteSuppressedError("browser-pane-page-session.restoreEmulation", error, "best-effort");
    });
    await this.applyDisplay(this.active, true);
  }

  get screencastRunning(): boolean {
    return this.screencast?.isRunning ?? false;
  }

  markLoading(): void {
    this.loading = true;
    this.callbacks.onChange();
  }

  /** Open tabs in order; the active one is marked. */
  tabs(): BrowserPaneTab[] {
    return this.book.order.map((page) => ({
      id: this.book.idOf(page),
      title: page === this.active ? this.title : (this.tabTitles.get(page) ?? ""),
      url: redactBrowserPaneUrl(page === this.active ? this.url : page.url()),
      active: page === this.active,
      ...(this.crashed.has(page) ? { crashed: true as const } : {})
    }));
  }

  /** A new blank tab, made active. */
  async openTab(): Promise<void> {
    await this.adopt(this.book.markOwn(await this.context.newPage()));
  }

  /** The active tab is one the user lent: Mokun did not open it. */
  get activeIsBorrowed(): boolean {
    return this.engine.capabilities.borrowsTabs && this.book.isForeign(this.active);
  }

  /** The user lent at least one of the open tabs. */
  get holdsBorrowedTab(): boolean {
    const { order } = this.book;
    return this.engine.capabilities.borrowsTabs && order.some((page) => this.book.isForeign(page));
  }

  /** False when no open tab has `id`. */
  async selectTab(id: string): Promise<boolean> {
    const page = this.book.byId(id);
    if (!page) return false;
    if (page !== this.active || !this.screencast) await this.adopt(page);
    return true;
  }

  /** False when no open tab has `id`. Closing the last tab ends the session. */
  async closeTab(id: string): Promise<boolean> {
    const page = this.book.byId(id);
    if (!page) return false;
    await page.close();
    return true;
  }

  /** Make `page` the active tab: listeners, CDP session, screencast. Switches run in order; the last request wins. */
  adopt(page: Page): Promise<void> {
    this.wanted = page;
    const run = this.adoptChain.then(() => this.adoptNow(page));
    this.adoptChain = run.catch((error: unknown) => {
      noteSuppressedError("browser-pane-page-session.adopt", error, "probe");
    });
    return run;
  }

  /** Resolves once every requested tab switch has run. */
  async whenAdopted(): Promise<void> {
    let tail: Promise<void>;
    do {
      tail = this.adoptChain;
      await tail;
    } while (tail !== this.adoptChain);
  }

  /** The tab's listeners, opener, id and place in the tab order, once. */
  private async register(page: Page): Promise<void> {
    if (!(await this.book.meet(page))) return;
    const opener = this.book.openerOf(page);
    const inherited = opener ? this.emulations.get(opener) : undefined;
    if (inherited && !this.emulations.has(page)) {
      this.storeEmulation(page, inherited);
      await applyColorScheme(page, inherited.colorScheme).catch((error: unknown) => {
        noteSuppressedError("browser-pane-page-session.inheritScheme", error, "best-effort");
      });
    }
    this.attachListeners(page);
    this.book.enter(page);
  }

  private async adoptNow(page: Page): Promise<void> {
    if (this.closed || page.isClosed()) return;
    await this.register(page);
    if (this.wanted !== page || (page === this.active && this.screencast)) return;
    const previous = this.screencast;
    const previousCdp = this.cdp;
    this.active = page;
    this.screencast = undefined;
    this.cdp = undefined;
    if (previous) await previous.detach();
    else
      await previousCdp?.detach().catch((error: unknown) => {
        noteSuppressedError("browser-pane-page-session.adoptNow-2", error, "probe");
      });
    if (!this.crashed.has(page)) await this.attachActive(page);
    this.url = page.url();
    await this.refreshTitle();
    await this.refreshHistory();
    this.callbacks.onChange();
  }

  private async attachActive(page: Page): Promise<void> {
    try {
      const cdp = await this.context.newCDPSession(page);
      this.cdp = cdp;
      await this.applyDisplay(page);
      this.screencast = new BrowserPaneScreencast(cdp, (frame) => this.callbacks.onFrame(frame));
      if (this.visible) await this.screencast.start(this.maxFrameSize());
    } catch (error) {
      console.warn(`[browser-pane] CDP attach failed: ${unknownErrorMessage(error)}`);
    }
  }

  /** The active tab's renderer died. */
  get activeCrashed(): boolean {
    return this.crashed.has(this.active);
  }

  /** Swap the crashed active tab for a fresh page; the address to open in it. */
  async replaceCrashedActive(): Promise<string> {
    const dead = this.active;
    const url = dead.url();
    const fresh = this.book.markOwn(await this.context.newPage());
    const emulation = this.emulations.get(dead);
    if (emulation) this.storeEmulation(fresh, emulation);
    await this.adopt(fresh);
    await dead.close().catch((error: unknown) => {
      noteSuppressedError("browser-pane-page-session.replaceCrashed", error, "probe");
    });
    return url;
  }

  private handleCrash(page: Page): void {
    this.crashed.add(page);
    this.prompts.dropPage(page);
    this.tabLogs.release(page);
    if (page === this.active) {
      // A dead renderer answers nothing: never wait on its screencast or session.
      if (this.screencast) this.screencast.abandon();
      else {
        void this.cdp?.detach().catch((error: unknown) => {
          noteSuppressedError("browser-pane-page-session.crash", error, "probe");
        });
      }
      this.screencast = undefined;
      this.cdp = undefined;
      this.loading = false;
    }
    this.callbacks.onChange();
  }

  async setVisible(visible: boolean): Promise<void> {
    this.visible = visible;
    if (!this.screencast) return;
    if (visible) await this.screencast.start(this.maxFrameSize());
    else await this.screencast.stop();
  }

  async setDisplay(display: BrowserPaneDisplay): Promise<void> {
    this.display = display;
    await this.applyDisplay(this.active);
    // Frames follow the viewport by themselves; only a new scale bound restarts.
    if (this.visible && this.screencast) await this.screencast.start(this.maxFrameSize());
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
    this.screencast?.ack();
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

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.releaseTabLogs();
    if (this.screencast) await this.screencast.detach();
    this.screencast = undefined;
    this.prompts.clear();
    await this.opened.close().catch((error: unknown) => {
      console.warn(`[browser-pane] closing browser failed: ${unknownErrorMessage(error)}`);
    });
  }

  private releaseTabLogs(): void {
    for (const tab of this.book.order) this.tabLogs.release(tab);
  }

  /** The bound for every viewport at the client's scale, so a resize never restarts the screencast. */
  private maxFrameSize(): BrowserPaneViewport {
    const side = BROWSER_PANE_MAX_VIEWPORT_SIDE * this.display.deviceScaleFactor;
    return { width: side, height: side };
  }

  private async applyDisplay(page: Page, rethrow = false): Promise<void> {
    if (!this.engine.capabilities.sizesViewport) {
      // The user's window sizes the page: follow what it reports.
      const shown = await readPageDisplay(page);
      if (shown && page === this.active) this.display = shown;
      return;
    }
    const emulation = this.emulations.get(page);
    const { viewport, deviceScaleFactor } = this.display;
    const zoom = this.zooms.get(page) ?? 1;
    const shown = zoomedViewport(
      emulation?.device ? { width: emulation.width!, height: emulation.height! } : viewport,
      zoom
    );
    try {
      const current = page.viewportSize();
      if (!current || current.width !== shown.width || current.height !== shown.height) {
        await page.setViewportSize(shown);
      }
      // The context fixed its scale at launch; a changed scale and every device flag go through CDP.
      if (this.active === page && this.cdp) {
        await applyDeviceOverride(this.cdp, emulation, {
          viewport,
          deviceScaleFactor,
          zoom,
          contextScaleFactor: this.contextScaleFactor,
          browserVersion: this.browser.version()
        });
      }
    } catch (error) {
      if (rethrow) throw error;
      console.warn(`[browser-pane] viewport update failed: ${unknownErrorMessage(error)}`);
    }
  }

  /** A background tab keeps its title / url current for the tab strip. */
  private async refreshBackgroundTab(page: Page): Promise<void> {
    try {
      const title = await racePageRead(page.title());
      if (title !== undefined) this.tabTitles.set(page, title);
    } catch (error) {
      console.debug(`[browser-pane] background title read skipped: ${unknownErrorMessage(error)}`);
    }
    this.callbacks.onChange();
  }

  private attachListeners(page: Page): void {
    watchPagePrompts(page, this.prompts);
    this.callbacks.onPage(page);
    this.loadErrors.track(page);
    // A background tab only keeps its strip entry current.
    const isActive = (): boolean => {
      if (page === this.active) return true;
      void this.refreshBackgroundTab(page);
      return false;
    };
    const retitle = (): void => void this.refreshTitle().then(() => this.callbacks.onChange());
    page.on("framenavigated", (frame) => {
      if (frame !== page.mainFrame() || !isActive()) return;
      this.url = page.url();
      void this.afterNavigation(page);
    });
    page.on("domcontentloaded", () => {
      if (isActive()) retitle();
    });
    page.on("load", () => {
      if (!isActive()) return;
      this.loading = false;
      retitle();
    });
    page.on("close", () => void this.handlePageClosed(page));
    page.on("crash", () => this.handleCrash(page));
  }

  private async afterNavigation(page: Page): Promise<void> {
    // Same-document navigations (pushState) never fire `load`.
    try {
      const state = await page.evaluate("document.readyState");
      if (page === this.active) this.loading = state !== "complete";
    } catch (error) {
      if (page === this.active) this.loading = true;
      console.debug(`[browser-pane] readyState read skipped: ${unknownErrorMessage(error)}`);
    }
    await this.refreshTitle();
    await this.refreshHistory();
    if (!this.engine.capabilities.sizesViewport) await this.applyDisplay(page);
    this.callbacks.onChange();
  }

  private async handlePageClosed(page: Page): Promise<void> {
    const index = this.book.leave(page);
    if (this.closed) return;
    if (page !== this.active) {
      this.callbacks.onChange();
      return;
    }
    const opener = this.book.openerOf(page);
    const open = this.book.order.filter((candidate) => !candidate.isClosed());
    const neighbour = open[Math.min(Math.max(index, 0), open.length - 1)];
    const next = opener && !opener.isClosed() ? opener : neighbour;
    if (next) {
      await this.adopt(next);
      return;
    }
    this.handleGone();
  }

  private handleGone(): void {
    if (this.closed) return;
    this.closed = true;
    void this.screencast?.detach();
    this.screencast = undefined;
    this.releaseTabLogs();
    this.prompts.clear();
    // The last tab closing leaves the context alive: its sign-ins still flow back.
    void this.opened.close().catch((error: unknown) => {
      console.debug(`[browser-pane] browser already gone: ${unknownErrorMessage(error)}`);
    });
    this.callbacks.onClosed();
  }
}
