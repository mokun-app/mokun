/**
 * The engine under a pane host: where its browser comes from and what that
 * browser lets the pane do. `pane` is the headless Chromium the pane owns;
 * `chrome` is a tab group of the user's own browser reached through the Mokun
 * extension (`chrome-extension/extension-engine.ts`). Every difference between
 * the two lives in this object — the host, its actions and its handlers are
 * the same for both.
 */

import type { Browser, BrowserContext, Page } from "playwright";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import type { BrowserPaneConnection } from "./browser-pane-connection.js";
import type { BrowserPaneCookieJar } from "./browser-pane-cookie-jar.js";
import { openPaneContext } from "./browser-pane-context.js";
import type { BrowserPaneDisplay } from "./browser-pane-display.js";
import type { BrowserPaneNetworkGuard } from "./browser-pane-network-guard.js";
import { launchChromium } from "./browser-pane-chromium.js";
import type { BrowserPaneHostOptions } from "./browser-pane-types.js";
import { createChromeEngine } from "./chrome-extension/extension-engine.js";
import type { BrowserPaneEngineKind } from "../../contracts/browser-step-card.js";

export interface BrowserPaneEngineCapabilities {
  /** The pane sets the page size and scale; otherwise the browser's own window does and the pane reads it. */
  sizesViewport: boolean;
  /** The pane answers certificate errors; otherwise the browser shows its own warning. */
  answersCertificateErrors: boolean;
  /** The pane draws the page's dropdowns and passkey prompts itself and shows its favicons; otherwise the browser's own UI does. */
  drawsPageUi: boolean;
  /** Some tabs are the user's own: the agent's `navigate` opens beside them instead of over them. */
  borrowsTabs: boolean;
}

/** An opened browser: its context, the tabs already in it and how to let go of it. */
export interface BrowserPaneEngineSession {
  browser: Browser;
  context: BrowserContext;
  /** Tabs the context already holds, in order; none for a fresh pane browser. */
  pages: Page[];
  /** Ends the session (the pane's own browser seals its sign-ins into the jar first); a browser the user owns only disconnects and keeps its tabs. */
  close(): Promise<void>;
}

export interface BrowserPaneEngine {
  readonly kind: BrowserPaneEngineKind;
  readonly capabilities: BrowserPaneEngineCapabilities;
  /** Present when the browser is the user's and Mokun connects to it. */
  readonly connection?: BrowserPaneConnection;
  open(
    display: BrowserPaneDisplay,
    options: { cookies?: BrowserPaneCookieJar; guard?: BrowserPaneNetworkGuard }
  ): Promise<BrowserPaneEngineSession>;
  /** The host is done with the engine for good: drop what waits between sessions. */
  dispose?(): void;
}

/** Seals this context's storage (cookies + origins) into the jar for one-shot consumers; `epoch` is the jar's sign-out count when the context joined. */
async function sealStorage(
  context: BrowserContext,
  jar: BrowserPaneCookieJar | undefined,
  epoch: number
): Promise<void> {
  if (!jar) return;
  try {
    await jar.saveStorageState(await context.storageState(), epoch);
  } catch (error) {
    noteSuppressedError("browser-pane-engine.storage-snapshot", error, "best-effort");
  }
}

/** The headless Chromium of the pane: its own context, the shared cookie profile, ad blocking. */
export const PANE_ENGINE: BrowserPaneEngine = {
  kind: "pane",
  capabilities: {
    sizesViewport: true,
    answersCertificateErrors: true,
    drawsPageUi: true,
    borrowsTabs: false
  },
  async open(display, options) {
    const browser = await launchChromium();
    try {
      const opened = await openPaneContext(browser, display, options);
      const epoch = options.cookies?.signOutEpoch ?? 0;
      return {
        browser,
        context: opened.context,
        pages: [],
        close: async () => {
          await sealStorage(opened.context, options.cookies, epoch);
          await opened.detachCookies?.();
          await browser.close();
        }
      };
    } catch (error) {
      await browser.close().catch((closeError: unknown) => {
        console.warn(
          `[browser-pane] closing after failed setup: ${unknownErrorMessage(closeError)}`
        );
      });
      throw error;
    }
  }
};

/** The engine a host runs on: the pane's own Chromium unless it asks for the user's Chrome. */
export function resolveBrowserPaneEngine(
  options: Pick<BrowserPaneHostOptions, "engine" | "chromeEngine">
): BrowserPaneEngine {
  const { engine } = options;
  if (engine === "chrome") return createChromeEngine(options.chromeEngine);
  return typeof engine === "object" ? engine : PANE_ENGINE;
}

export type { BrowserPaneEngineKind };
