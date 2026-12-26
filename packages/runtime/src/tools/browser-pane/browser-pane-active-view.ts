/**
 * The view of the tab the pane shows: its page and DevTools session, address,
 * title, loading and history, its size and appearance, and its screencast.
 * Which tabs exist and which one is shown is `browser-pane-page-session.ts`.
 */

import type { Browser, BrowserContext, CDPSession, Page } from "playwright";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import type { BrowserPaneEngine } from "./browser-pane-engine.js";
import type { BrowserPaneDisplay } from "./browser-pane-display.js";
import { evaluateInPage, type BrowserPaneEvaluateResult } from "./browser-pane-evaluate.js";
import { racePageRead, readHistoryFlags } from "./browser-pane-page-state.js";
import type { PickScope } from "./browser-pane-pick.js";
import type { BrowserPaneCapturedFrame } from "./browser-pane-screencast.js";
import { BrowserPaneActiveScreencast } from "./browser-pane-active-screencast.js";
import { BrowserPaneTabSizing } from "./browser-pane-tab-sizing.js";
import type { BrowserPaneEmulationStatus, BrowserPaneViewport } from "./browser-pane-types.js";

export interface BrowserPaneActiveViewParts {
  engine: BrowserPaneEngine;
  browser: Browser;
  context: BrowserContext;
  /** The client's pane size and scale at launch. */
  display: BrowserPaneDisplay;
  onFrame(frame: BrowserPaneCapturedFrame): void;
  /** url / title / loading / history or the size changed. */
  onChange(): void;
  /** `page`'s renderer died: nothing attaches to it or reads from it. */
  isCrashed(page: Page): boolean;
  /** A dialog holds `page`'s scripts. */
  isBlocked(page: Page): boolean;
  /** A title was read off `page`. */
  onTitle(page: Page, title: string): void;
}

export class BrowserPaneActiveView {
  url = "about:blank";
  title = "";
  loading = false;
  canGoBack = false;
  canGoForward = false;

  private active: Page;
  private cdp: CDPSession | undefined;
  private readonly screencast: BrowserPaneActiveScreencast;
  private readonly sizing: BrowserPaneTabSizing;

  constructor(
    private readonly parts: BrowserPaneActiveViewParts,
    first: Page
  ) {
    this.active = first;
    this.sizing = new BrowserPaneTabSizing(parts.engine, parts.browser, parts.display, () => ({
      page: this.active,
      cdp: this.cdp
    }));
    this.screencast = new BrowserPaneActiveScreencast(
      (frame) => parts.onFrame(frame),
      () => this.sizing.maxFrameSize()
    );
  }

  get page(): Page {
    return this.active;
  }

  /** `page` is the one in view, with its screencast set up. */
  shows(page: Page): boolean {
    return page === this.active && this.screencast.isAttached;
  }

  /** Bring `page` into view: let go of the previous tab, attach to this one and read its state. */
  async show(page: Page): Promise<void> {
    const previous = this.screencast.take();
    const previousCdp = this.cdp;
    this.active = page;
    this.cdp = undefined;
    if (previous) await previous.detach();
    else
      await previousCdp?.detach().catch((error: unknown) => {
        noteSuppressedError("browser-pane-page-session.adoptNow-2", error, "probe");
      });
    if (!this.parts.isCrashed(page)) await this.attach(page);
    this.url = page.url();
    await this.refreshTitle();
    await this.refreshHistory();
  }

  private async attach(page: Page): Promise<void> {
    try {
      const cdp = await this.parts.context.newCDPSession(page);
      this.cdp = cdp;
      await this.sizing.apply(page);
      await this.screencast.attach(cdp);
    } catch (error) {
      console.warn(`[browser-pane] CDP attach failed: ${unknownErrorMessage(error)}`);
    }
  }

  /** The renderer of the tab in view died. */
  dropCrashed(): void {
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

  /** The browser is closing: end the screencast and wait for it. */
  detachScreencast(): Promise<void> {
    return this.screencast.detach();
  }

  /** The browser is gone: end the screencast without waiting. */
  releaseScreencast(): void {
    void this.screencast.take()?.detach();
  }

  // ── what the page's events change ─────────────────────────────────────────

  /** The main frame of the page in view navigated. */
  navigated(page: Page): void {
    this.url = page.url();
    void this.afterNavigation(page);
  }

  /** The page in view fired `load`. */
  loaded(): void {
    this.loading = false;
    this.retitle();
  }

  /** Read the title again and tell the clients. */
  retitle(): void {
    void this.refreshTitle().then(() => this.parts.onChange());
  }

  markLoading(): void {
    this.loading = true;
    this.parts.onChange();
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
    if (!this.parts.engine.capabilities.sizesViewport) await this.sizing.apply(page);
    this.parts.onChange();
  }

  async refreshHistory(): Promise<void> {
    if (!this.cdp) return;
    const history = await racePageRead(readHistoryFlags(this.cdp));
    if (history) ({ canGoBack: this.canGoBack, canGoForward: this.canGoForward } = history);
  }

  async refreshTitle(): Promise<void> {
    const page = this.active;
    // A dialog or a dead renderer never answers; the title stays as it was.
    if (this.parts.isCrashed(page) || this.parts.isBlocked(page)) return;
    try {
      const title = await racePageRead(page.title());
      if (title === undefined) return;
      this.parts.onTitle(page, title);
      if (page === this.active) this.title = title;
    } catch (error) {
      // Mid-navigation the execution context is gone; the next event refreshes it.
      console.debug(`[browser-pane] title read skipped: ${unknownErrorMessage(error)}`);
    }
  }

  // ── size and appearance ───────────────────────────────────────────────────

  get emulation(): BrowserPaneEmulationStatus | undefined {
    return this.sizing.emulationOf(this.active);
  }

  get viewport(): BrowserPaneViewport {
    return this.sizing.viewportOf(this.active);
  }

  get zoom(): number {
    return this.sizing.zoomOf(this.active);
  }

  async setZoom(factor: number): Promise<void> {
    await this.sizing.setZoom(factor);
    this.parts.onChange();
  }

  async setEmulation(status: BrowserPaneEmulationStatus | undefined): Promise<void> {
    await this.sizing.setEmulation(status);
    this.parts.onChange();
  }

  get deviceCdp(): CDPSession | undefined {
    return this.sizing.deviceCdp;
  }

  restoreEmulation(): Promise<void> {
    return this.sizing.restore();
  }

  /** A popup takes over its opener's emulation; nothing to wait for when there is none. */
  inheritEmulation(page: Page, opener: Page | undefined): Promise<void> | undefined {
    return this.sizing.inherit(page, opener);
  }

  /** The page replacing `from` is emulated like it. */
  carryEmulation(from: Page, to: Page): void {
    this.sizing.carryEmulation(from, to);
  }

  async setDisplay(display: BrowserPaneDisplay): Promise<void> {
    this.sizing.setDisplay(display);
    await this.sizing.apply(this.active);
    await this.screencast.restart();
  }

  // ── screencast ────────────────────────────────────────────────────────────

  get screencastRunning(): boolean {
    return this.screencast.isRunning;
  }

  setVisible(visible: boolean): Promise<void> {
    return this.screencast.setVisible(visible);
  }

  ackFrame(): void {
    this.screencast.ack();
  }

  // ── reads ─────────────────────────────────────────────────────────────────

  get pickScope(): PickScope | undefined {
    return this.cdp && { cdp: this.cdp, page: this.active, context: this.parts.context };
  }

  async evaluate(expression: string): Promise<BrowserPaneEvaluateResult> {
    if (!this.cdp) throw new Error("The page is not ready yet.");
    return evaluateInPage(this.cdp, expression);
  }
}
