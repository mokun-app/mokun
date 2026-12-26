// The browser host of `browser` calls with `engine: "chrome"`: the tabs of the
// user's own Chrome, driven through the Mokun extension. One per chat, made on
// first use; its pane runs without the shared cookie profile, the recent-pages
// store and the GUI state feed, because nothing of it is shown in the app.
import {
  BrowserPaneHost,
  browserApprovalPageOf,
  sharedExtensionProbe,
  chromeEngineOptionsFor,
  resolveBrowserSearchTemplate
} from "@mokun/runtime";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";

const NOT_OFFERED_REFUSAL =
  "The user's own browser was not offered in this chat: the Mokun extension was not installed in it when the chat began. Use the browser pane, or ask the user to install the extension and start a new chat.";

const INCOGNITO_REFUSAL =
  "The user's own browser is not available in an incognito chat: it would not be incognito there. Use the browser pane, or ask the user to leave incognito.";

export interface ChromeBrowserPaneSlot {
  /** The host, or the reason this chat cannot have one. */
  get(): BrowserPaneHost | string;
  /** What the tool surface latched for this chat: whether `engine: "chrome"` was offered. */
  setOffered(offered: boolean | undefined): void;
  /** The host when this chat already made one; never makes it. */
  current(): BrowserPaneHost | undefined;
  dispose(): Promise<void>;
}

export function createChromeBrowserPaneSlot(
  ctx: GuiRuntimeContext,
  incognito: boolean
): ChromeBrowserPaneSlot {
  let host: BrowserPaneHost | undefined;
  let offered: boolean | undefined;
  return {
    setOffered: (value) => {
      offered = value;
    },
    get() {
      if (incognito) return INCOGNITO_REFUSAL;
      if (offered !== true) return NOT_OFFERED_REFUSAL;
      host ??= new BrowserPaneHost({
        engine: "chrome",
        chromeEngine: chromeEngineOptionsFor(ctx.configDir, { chat: ctx.isChatMode }),
        developerMode: () => ctx.settings.browserDeveloperMode === true,
        searchTemplate: () =>
          resolveBrowserSearchTemplate(
            ctx.settings.browserSearchEngine,
            ctx.settings.browserSearchEngineCustomUrl
          )
      });
      return host;
    },
    current: () => host,
    async dispose() {
      await host?.dispose();
      host = undefined;
    }
  };
}

/** The `browser` tool's two hosts as the builtin executor takes them. */
export function browserPanesOf(scope: {
  browserPane: BrowserPaneHost;
  chromeBrowserPane: ChromeBrowserPaneSlot;
}) {
  return {
    browserPane: scope.browserPane,
    chromeBrowserPane: () => scope.chromeBrowserPane.get(),
    openedChromeBrowserPane: () => scope.chromeBrowserPane.current()
  };
}

/**
 * What the tool surface reads of the user's browser settings: Developer mode, and whether their own
 * Chrome is offered. The answer waits for the first scan of the browsers; the slot learns what was
 * latched, so a call naming an engine that was never offered is refused.
 */
export function browserToolSurfaceDeps(
  ctx: GuiRuntimeContext,
  scope: { incognito: boolean; chromeBrowserPane: ChromeBrowserPaneSlot }
) {
  return {
    getBrowserDeveloperMode: () => ctx.settings.browserDeveloperMode === true,
    getBrowserChromeEngine: async (): Promise<boolean | undefined> => {
      const offered = scope.incognito ? false : await sharedExtensionProbe().settled();
      scope.chromeBrowserPane.setOffered(offered);
      return offered;
    }
  };
}

/** The pages an approval is judged on: the pane's, and the user's own Chrome's once the agent opened it. */
export function browserPagesOf(scope: {
  browserPane: BrowserPaneHost;
  chromeBrowserPane: ChromeBrowserPaneSlot;
}): {
  browserPage?: ReturnType<typeof browserApprovalPageOf>;
  chromeBrowserPage?: ReturnType<typeof browserApprovalPageOf>;
} {
  const pane = scope.browserPane.state();
  const chrome = scope.chromeBrowserPane.current()?.state();
  return {
    ...(pane ? { browserPage: browserApprovalPageOf(pane) } : {}),
    ...(chrome ? { chromeBrowserPage: browserApprovalPageOf(chrome) } : {})
  };
}
