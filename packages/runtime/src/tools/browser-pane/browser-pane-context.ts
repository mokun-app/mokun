/**
 * The browser context of one pane: the page size and scale, the network guard
 * (installed first, the ad blocker runs ahead of it and hands on), the
 * overscroll guard and the shared cookie profile.
 */

import type { Browser, BrowserContext } from "playwright";
import { enableBrowserPaneAdBlock } from "./browser-pane-ad-block.js";
import type { BrowserPaneCookieJar } from "./browser-pane-cookie-jar.js";
import type { BrowserPaneDisplay } from "./browser-pane-display.js";
import type { BrowserPaneNetworkGuard } from "./browser-pane-network-guard.js";
import { installBrowserPaneOverscrollGuard } from "./browser-pane-overscroll.js";

export interface PaneContext {
  context: BrowserContext;
  /** Captures the context's cookies into the jar one last time (none without a jar). */
  detachCookies: (() => Promise<void>) | undefined;
}

export async function openPaneContext(
  browser: Browser,
  display: BrowserPaneDisplay,
  options: { cookies?: BrowserPaneCookieJar; guard?: BrowserPaneNetworkGuard }
): Promise<PaneContext> {
  const context = await browser.newContext({
    viewport: display.viewport,
    deviceScaleFactor: display.deviceScaleFactor,
    serviceWorkers: "block"
  });
  await options.guard?.install(context);
  await enableBrowserPaneAdBlock(context);
  await installBrowserPaneOverscrollGuard(context);
  return {
    context,
    detachCookies: options.cookies ? await options.cookies.attach(context) : undefined
  };
}
