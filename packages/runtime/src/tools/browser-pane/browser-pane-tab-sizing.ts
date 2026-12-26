/**
 * What size each tab of the pane renders at: the client's own display, a device
 * emulation or color scheme of the tab, and its page zoom.
 */

import type { Browser, CDPSession, Page } from "playwright";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import { readPageDisplay, type BrowserPaneDisplay } from "./browser-pane-display.js";
import {
  applyColorScheme,
  applyDeviceOverride,
  clobbersDevice,
  zoomedViewport
} from "./browser-pane-emulation.js";
import type { BrowserPaneEngine } from "./browser-pane-engine.js";
import {
  BROWSER_PANE_MAX_VIEWPORT_SIDE,
  type BrowserPaneEmulationStatus,
  type BrowserPaneViewport
} from "./browser-pane-types.js";

const WINDOW_SIZED_BY_BROWSER =
  "Your own browser sizes its pages with its window: zoom and device emulation are available only in the Mokun browser pane.";

/** The tab shown now and its CDP session, when it has one. */
type ActiveTab = () => { page: Page; cdp: CDPSession | undefined };

export class BrowserPaneTabSizing {
  /** Tabs shown as another device or color scheme (`browser-pane-emulation.ts`). */
  private readonly emulations = new WeakMap<Page, BrowserPaneEmulationStatus>();
  /** Page zoom factors of the tabs that are not at 100 %. */
  private readonly zooms = new WeakMap<Page, number>();
  private readonly contextScaleFactor: number;

  constructor(
    private readonly engine: BrowserPaneEngine,
    private readonly browser: Browser,
    private display: BrowserPaneDisplay,
    private readonly active: ActiveTab
  ) {
    this.contextScaleFactor = display.deviceScaleFactor;
  }

  /** How `page` is shown instead of following the pane; undefined = it follows. */
  emulationOf(page: Page): BrowserPaneEmulationStatus | undefined {
    return this.emulations.get(page);
  }

  /** `page`'s zoom factor (1 = 100 %). */
  zoomOf(page: Page): number {
    return this.zooms.get(page) ?? 1;
  }

  /** The CSS-px viewport `page` renders at: the emulated size, else the pane's, divided by the page zoom. */
  viewportOf(page: Page): BrowserPaneViewport {
    const { device, width, height } = this.emulationOf(page) ?? {};
    return zoomedViewport(
      device && width && height ? { width, height } : this.display.viewport,
      this.zoomOf(page)
    );
  }

  async setZoom(factor: number): Promise<void> {
    this.requireSizedViewport();
    const { page } = this.active();
    const previous = this.zooms.get(page);
    if (factor === 1) this.zooms.delete(page);
    else this.zooms.set(page, factor);
    try {
      await this.apply(page, true);
    } catch (error) {
      if (previous === undefined) this.zooms.delete(page);
      else this.zooms.set(page, previous);
      throw error;
    }
  }

  async setEmulation(status: BrowserPaneEmulationStatus | undefined): Promise<void> {
    this.requireSizedViewport();
    const { page } = this.active();
    const previous = this.emulations.get(page);
    this.storeEmulation(page, status);
    try {
      await applyColorScheme(page, status?.colorScheme);
      await this.apply(page, true);
    } catch (error) {
      this.storeEmulation(page, previous);
      throw error;
    }
  }

  /** A popup takes over its opener's emulation, unless it has one already; nothing to wait for otherwise. */
  inherit(page: Page, opener: Page | undefined): Promise<void> | undefined {
    const inherited = opener ? this.emulations.get(opener) : undefined;
    if (!inherited || this.emulations.has(page)) return undefined;
    this.storeEmulation(page, inherited);
    return applyColorScheme(page, inherited.colorScheme).catch((error: unknown) => {
      noteSuppressedError("browser-pane-page-session.inheritScheme", error, "best-effort");
    });
  }

  /** The page replacing `from` is emulated like it. */
  carryEmulation(from: Page, to: Page): void {
    const emulation = this.emulations.get(from);
    if (emulation) this.storeEmulation(to, emulation);
  }

  /** The active tab's DevTools session while it renders as a touch device, which Playwright's own captures would undo. */
  get deviceCdp(): CDPSession | undefined {
    const { page, cdp } = this.active();
    return cdp && clobbersDevice(this.emulationOf(page)) ? cdp : undefined;
  }

  /** Playwright's own captures undo a mobile or zoom override: put it back. */
  async restore(): Promise<void> {
    const { page, cdp } = this.active();
    if (!cdp || (!clobbersDevice(this.emulationOf(page)) && this.zoomOf(page) === 1)) return;
    await cdp.send("Emulation.clearDeviceMetricsOverride").catch((error: unknown) => {
      noteSuppressedError("browser-pane-page-session.restoreEmulation", error, "best-effort");
    });
    await this.apply(this.active().page, true);
  }

  /** The client's pane size and scale changed. */
  setDisplay(display: BrowserPaneDisplay): void {
    this.display = display;
  }

  /** The bound for every viewport at the client's scale, so a resize never restarts the screencast. */
  maxFrameSize(): BrowserPaneViewport {
    const side = BROWSER_PANE_MAX_VIEWPORT_SIDE * this.display.deviceScaleFactor;
    return { width: side, height: side };
  }

  /** Bring `page` to the size it should render at; a failure is logged unless `rethrow`. */
  async apply(page: Page, rethrow = false): Promise<void> {
    if (!this.engine.capabilities.sizesViewport) {
      // The user's window sizes the page: follow what it reports.
      const shown = await readPageDisplay(page);
      if (shown && page === this.active().page) this.display = shown;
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
      const active = this.active();
      if (active.page === page && active.cdp) {
        await applyDeviceOverride(active.cdp, emulation, {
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

  private requireSizedViewport(): void {
    if (!this.engine.capabilities.sizesViewport) throw new Error(WINDOW_SIZED_BY_BROWSER);
  }

  private storeEmulation(page: Page, status: BrowserPaneEmulationStatus | undefined): void {
    if (status) this.emulations.set(page, status);
    else this.emulations.delete(page);
  }
}
