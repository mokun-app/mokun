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

import type { Page } from "playwright";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
export { clampBrowserPaneDisplay, type BrowserPaneDisplay } from "./browser-pane-display.js";
import type { BrowserPaneNetworkGuard } from "./browser-pane-network-guard.js";
import type { BrowserPaneEngine, BrowserPaneEngineSession } from "./browser-pane-engine.js";
import type { BrowserPaneDisplay } from "./browser-pane-display.js";
import { redactBrowserPaneUrl } from "./browser-pane-url-redaction.js";
import { BrowserPaneLoadErrors } from "./browser-pane-load-errors.js";
import { installPagePrompts, watchPagePrompts } from "./browser-pane-page-prompts.js";
import type { BrowserPaneCookieJar } from "./browser-pane-cookie-jar.js";
import type { BrowserPaneTab } from "./browser-pane-types.js";
import { racePageRead } from "./browser-pane-page-state.js";
import {
  BrowserPaneActiveTab,
  type BrowserPanePageSessionCallbacks
} from "./browser-pane-active-tab.js";

/** A dropdown click this soon after the user's own input is theirs (agent clicks open nothing). */
const USER_INPUT_WINDOW_MS = 1_500;

export class BrowserPanePageSession extends BrowserPaneActiveTab {
  private closed = false;
  /** Failed main-frame navigations per tab, until a page commits. */
  readonly loadErrors = new BrowserPaneLoadErrors();
  /** Tab switches run one after another; the page asked for last wins. */
  private adoptChain: Promise<void> = Promise.resolve();
  private wanted: Page | undefined;

  private constructor(
    engine: BrowserPaneEngine,
    private readonly opened: BrowserPaneEngineSession,
    first: Page,
    display: BrowserPaneDisplay,
    callbacks: BrowserPanePageSessionCallbacks
  ) {
    super(engine, opened, first, display, callbacks);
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

  get isClosed(): boolean {
    return this.closed;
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
    if (page !== this.active || !this.screencast.isAttached) await this.adopt(page);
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
    await this.sizing.inherit(page, this.book.openerOf(page));
    this.attachListeners(page);
    this.book.enter(page);
  }

  private async adoptNow(page: Page): Promise<void> {
    if (this.closed || page.isClosed()) return;
    await this.register(page);
    if (this.wanted !== page || (page === this.active && this.screencast.isAttached)) return;
    const previous = this.screencast.take();
    const previousCdp = this.cdp;
    this.active = page;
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
      await this.sizing.apply(page);
      await this.screencast.attach(cdp);
    } catch (error) {
      console.warn(`[browser-pane] CDP attach failed: ${unknownErrorMessage(error)}`);
    }
  }

  /** Swap the crashed active tab for a fresh page; the address to open in it. */
  async replaceCrashedActive(): Promise<string> {
    const dead = this.active;
    const url = dead.url();
    const fresh = this.book.markOwn(await this.context.newPage());
    this.sizing.carryEmulation(dead, fresh);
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
      const screencast = this.screencast.take();
      if (screencast) screencast.abandon();
      else {
        void this.cdp?.detach().catch((error: unknown) => {
          noteSuppressedError("browser-pane-page-session.crash", error, "probe");
        });
      }
      this.cdp = undefined;
      this.loading = false;
    }
    this.callbacks.onChange();
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.releaseTabLogs();
    await this.screencast.detach();
    this.prompts.clear();
    await this.opened.close().catch((error: unknown) => {
      console.warn(`[browser-pane] closing browser failed: ${unknownErrorMessage(error)}`);
    });
  }

  private releaseTabLogs(): void {
    for (const tab of this.book.order) this.tabLogs.release(tab);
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
    if (!this.engine.capabilities.sizesViewport) await this.sizing.apply(page);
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
    void this.screencast.take()?.detach();
    this.releaseTabLogs();
    this.prompts.clear();
    // The last tab closing leaves the context alive: its sign-ins still flow back.
    void this.opened.close().catch((error: unknown) => {
      console.debug(`[browser-pane] browser already gone: ${unknownErrorMessage(error)}`);
    });
    this.callbacks.onClosed();
  }
}
