/**
 * The open tabs of a pane session and their lifecycle: each page's listeners and
 * logs, the switches that bring one into view, and what follows when a tab
 * opens, crashes or closes.
 */

import type { BrowserContext, Page } from "playwright";

import { watchLiveSockets } from "./browser-pane-edit-refresh.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import type { BrowserPaneActiveView } from "./browser-pane-active-view.js";
import type { BrowserPaneDiagnostics } from "./browser-pane-diagnostics.js";
import type { BrowserPaneLoadErrors } from "./browser-pane-load-errors.js";
import type { BrowserPaneLogEntry, BrowserPaneNetworkEntry } from "./browser-pane-log-entries.js";
import { watchPagePrompts } from "./browser-pane-page-prompts.js";
import { racePageRead } from "./browser-pane-page-state.js";
import type { BrowserPanePrompts } from "./browser-pane-prompts.js";
import { BrowserPaneTabBook } from "./browser-pane-tab-book.js";
import { BrowserPaneTabLogs } from "./browser-pane-tab-logs.js";
import type { BrowserPanePageErrors, BrowserPaneTab } from "./browser-pane-types.js";
import { redactBrowserPaneUrl } from "./browser-pane-url-redaction.js";

export interface BrowserPaneOpenTabsParts {
  context: BrowserContext;
  /** The view the shown tab is read through. */
  view: BrowserPaneActiveView;
  prompts: BrowserPanePrompts;
  loadErrors: BrowserPaneLoadErrors;
  /** The browser lends tabs Mokun did not open. */
  borrowsTabs: boolean;
  isClosed(): boolean;
  /** A tab's listeners are being attached (once per tab). */
  onPage(page: Page): void;
  onChange(): void;
  /** The last tab closed. */
  onGone(): void;
}

export class BrowserPaneOpenTabs {
  private readonly book = new BrowserPaneTabBook();
  private readonly titles = new WeakMap<Page, string>();
  /** Tabs whose renderer died; `replaceCrashedActive` swaps one for a fresh page. */
  private readonly crashed = new WeakSet<Page>();
  /** Console / network log of every tab, bound to the tab from its creation. */
  private readonly logs: BrowserPaneTabLogs;
  /** Tab switches run one after another; the page asked for last wins. */
  private adoptChain: Promise<void> = Promise.resolve();
  private wanted: Page | undefined;

  constructor(private readonly parts: BrowserPaneOpenTabsParts) {
    this.logs = new BrowserPaneTabLogs(parts.context, () => parts.onChange());
  }

  /** Mokun opened `page` (also the blank tab a fresh connection starts with). */
  markOwn(page: Page): Page {
    return this.book.markOwn(page);
  }

  /** Start logging `page`. */
  track(page: Page): void {
    this.logs.track(page);
  }

  noteTitle(page: Page, title: string): void {
    this.titles.set(page, title);
  }

  isCrashed(page: Page): boolean {
    return this.crashed.has(page);
  }

  list(): BrowserPaneTab[] {
    const { view } = this.parts;
    return this.book.order.map((page) => ({
      id: this.book.idOf(page),
      title: page === view.page ? view.title : (this.titles.get(page) ?? ""),
      url: redactBrowserPaneUrl(page === view.page ? view.url : page.url()),
      active: page === view.page,
      ...(this.crashed.has(page) ? { crashed: true as const } : {})
    }));
  }

  async open(): Promise<void> {
    await this.adopt(this.book.markOwn(await this.parts.context.newPage()));
  }

  get activeIsBorrowed(): boolean {
    return this.parts.borrowsTabs && this.book.isForeign(this.parts.view.page);
  }

  get holdsBorrowedTab(): boolean {
    const { order } = this.book;
    return this.parts.borrowsTabs && order.some((page) => this.book.isForeign(page));
  }

  async select(id: string): Promise<boolean> {
    const page = this.book.byId(id);
    if (!page) return false;
    if (!this.parts.view.shows(page)) await this.adopt(page);
    return true;
  }

  async close(id: string): Promise<boolean> {
    const page = this.book.byId(id);
    if (!page) return false;
    await page.close();
    return true;
  }

  adopt(page: Page): Promise<void> {
    this.wanted = page;
    const run = this.adoptChain.then(() => this.adoptNow(page));
    this.adoptChain = run.catch((error: unknown) => {
      noteSuppressedError("browser-pane-open-tabs.adopt", error, "probe");
    });
    return run;
  }

  async whenAdopted(): Promise<void> {
    let tail: Promise<void>;
    do {
      tail = this.adoptChain;
      await tail;
    } while (tail !== this.adoptChain);
  }

  /** The tab's listeners, opener, id and place in the tab order, once. */
  async register(page: Page): Promise<void> {
    if (!(await this.book.meet(page))) return;
    const inheriting = this.parts.view.inheritEmulation(page, this.book.openerOf(page));
    if (inheriting) await inheriting;
    this.attachListeners(page);
    this.book.enter(page);
  }

  private async adoptNow(page: Page): Promise<void> {
    if (this.parts.isClosed() || page.isClosed()) return;
    await this.register(page);
    if (this.wanted !== page || this.parts.view.shows(page)) return;
    await this.parts.view.show(page);
    this.parts.onChange();
  }

  async replaceCrashedActive(): Promise<string> {
    const dead = this.parts.view.page;
    const url = dead.url();
    const fresh = this.book.markOwn(await this.parts.context.newPage());
    this.parts.view.carryEmulation(dead, fresh);
    await this.adopt(fresh);
    await dead.close().catch((error: unknown) => {
      noteSuppressedError("browser-pane-open-tabs.replaceCrashed", error, "probe");
    });
    return url;
  }

  logsOf(id?: string): { tabId: string; logs: BrowserPaneDiagnostics } | undefined {
    const page = id === undefined ? this.parts.view.page : this.book.byId(id);
    const logs = page && this.logs.collector(page);
    return page && logs ? { tabId: this.book.idOf(page), logs } : undefined;
  }

  consoleEntries(): BrowserPaneLogEntry[] {
    return this.logs.console(this.parts.view.page);
  }

  networkEntries(): BrowserPaneNetworkEntry[] {
    return this.logs.network(this.parts.view.page);
  }

  watchPageErrors(): { report: () => BrowserPanePageErrors | undefined } {
    return this.logs.watchErrors(this.parts.view.page);
  }

  releaseLogs(): void {
    for (const tab of this.book.order) this.logs.release(tab);
  }

  private handleCrash(page: Page): void {
    this.crashed.add(page);
    this.parts.prompts.dropPage(page);
    this.logs.release(page);
    if (page === this.parts.view.page) this.parts.view.dropCrashed();
    this.parts.onChange();
  }

  /** A background tab keeps its title / url current for the tab strip. */
  private async refreshBackgroundTab(page: Page): Promise<void> {
    try {
      const title = await racePageRead(page.title());
      if (title !== undefined) this.titles.set(page, title);
    } catch (error) {
      console.debug(`[browser-pane] background title read skipped: ${unknownErrorMessage(error)}`);
    }
    this.parts.onChange();
  }

  private attachListeners(page: Page): void {
    const { view, prompts, loadErrors } = this.parts;
    watchPagePrompts(page, prompts);
    watchLiveSockets(page);
    this.parts.onPage(page);
    loadErrors.track(page);
    // A background tab only keeps its strip entry current.
    const isActive = (): boolean => {
      if (page === view.page) return true;
      void this.refreshBackgroundTab(page);
      return false;
    };
    page.on("framenavigated", (frame) => {
      if (frame !== page.mainFrame() || !isActive()) return;
      view.navigated(page);
    });
    page.on("domcontentloaded", () => {
      if (isActive()) view.retitle();
    });
    page.on("load", () => {
      if (isActive()) view.loaded();
    });
    page.on("close", () => void this.handlePageClosed(page));
    page.on("crash", () => this.handleCrash(page));
  }

  private async handlePageClosed(page: Page): Promise<void> {
    const index = this.book.leave(page);
    if (this.parts.isClosed()) return;
    if (page !== this.parts.view.page) {
      this.parts.onChange();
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
    this.parts.onGone();
  }
}
