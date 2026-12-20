/**
 * The `chrome` engine of the browser pane: the tabs of Mokun's tab group in the
 * user's own browser, driven through the Mokun extension and a loopback relay.
 * What the engine changes against the pane's own Chromium is declared once in
 * `capabilities`: the user's window sizes the page, Chrome answers certificate
 * warnings and draws dropdowns and passkey prompts, and the cookie jar is never
 * attached — the user's sign-ins stay in their browser. Closing only
 * disconnects: the tabs stay open and the extension greys their group.
 */

import type { BrowserPaneEngine } from "../browser-pane-engine.js";
import { unknownErrorMessage } from "../../../utils/unknown-error.js";
import { paneDeadlineMs } from "../browser-pane-deadline.js";
import { loadPlaywrightModule } from "../../browser-verify/playwright.js";
import { ChromeConnector, type ChromeConnectorOptions } from "./extension-connect.js";
import { sharedSealingStore } from "../../../utils/os-secret-store.js";
import { ChromePairingStore, chromePairingPath } from "./extension-pairing.js";
import { redactRelaySecrets, type ExtensionRelay } from "./extension-relay.js";

export type ChromeEngineOptions = ChromeConnectorOptions;

/**
 * The engine options of the product: pairings kept per browser profile in the config dir, and the
 * tab group named after the app's mode (Chat and Code run in processes that do not know each other).
 */
export function chromeEngineOptionsFor(
  configDir: string,
  mode: { chat: boolean }
): ChromeEngineOptions {
  return {
    pairing: new ChromePairingStore(chromePairingPath(configDir), sharedSealingStore(configDir)),
    tabGroupTitle: mode.chat ? "Mokun" : "Mokun Code"
  };
}

export function createChromeEngine(options: ChromeEngineOptions = {}): BrowserPaneEngine {
  const connector = new ChromeConnector(options);
  return {
    kind: "chrome",
    capabilities: {
      sizesViewport: false,
      answersCertificateErrors: false,
      drawsPageUi: false,
      borrowsTabs: true
    },
    connection: connector,
    async open(_display, { guard }) {
      const playwright = await loadPlaywrightModule();
      if (!playwright) throw new Error("Playwright is not installed in the Mokun runtime.");
      const { relay, profile } = await connector.connect();
      try {
        return await withinAttachDeadline(relay, profile.browserName, async () => {
          const browser = await playwright.chromium.connectOverCDP(relay.cdpEndpoint());
          const context = browser.contexts()[0];
          if (!context) throw new Error("The browser opened no context.");
          await guard?.install(context);
          return {
            browser,
            context,
            pages: context.pages(),
            close: () => disconnect(browser, relay)
          };
        });
      } catch (error) {
        relay.stop();
        // Playwright's errors quote the endpoint it connected to.
        throw new Error(redactRelaySecrets(unknownErrorMessage(error)));
      }
    },
    dispose: () => connector.dispose()
  };
}

/** `attach`, cut when the browser stops answering mid-attach (a tab that is navigating answers late or never); the relay ends so its pending calls fail. */
async function withinAttachDeadline<T>(
  relay: ExtensionRelay,
  browserName: string,
  attach: () => Promise<T>
): Promise<T> {
  const ms = paneDeadlineMs("navigate");
  let timer: NodeJS.Timeout | undefined;
  const cut = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      relay.stop();
      reject(
        new Error(
          `${browserName} did not answer within ${Math.round(ms / 1000)} s while Mokun attached to its tabs. Call the browser tool again.`
        )
      );
    }, ms);
    timer.unref();
  });
  try {
    return await Promise.race([attach(), cut]);
  } finally {
    clearTimeout(timer);
  }
}

async function disconnect(
  browser: { close(): Promise<void> },
  relay: ExtensionRelay
): Promise<void> {
  try {
    await browser.close();
  } finally {
    relay.stop();
  }
}
