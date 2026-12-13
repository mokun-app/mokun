/**
 * What the chat asks of the browser pane: show a step card's page, save its
 * calls as an Ablauf, and open a link of the answer (a page of the chat's own
 * dev server opens in the pane). The pane itself is the app shell's; the chat
 * only sees these three verbs.
 */

import { createContext, useContext, useMemo, useRef, type JSX, type ReactNode } from "react";
import { browserShowTab } from "../../domain/browser-show.js";
import type { BrowserPaneTabView } from "../../domain/browser-pane.js";
import type { BrowserShowTarget } from "../../domain/presentation-browser-step.js";
import type { BrowserPanePort } from "../browser/browser-pane-port.js";
import { routeChatLink } from "./chat-link-route.js";

/** What the pane knows of a card's page while its tab is open. */
export interface BrowserPageFacts {
  title: string;
  favicon?: string;
}

export interface BrowserStepHost {
  show: (target: BrowserShowTarget) => void;
  /** The open tab on the card's page: its title and icon; null when no tab fits or it has no title yet. */
  pageOf: (target: BrowserShowTarget) => BrowserPageFacts | null;
  openLink: (url: string) => void;
  /** "Als Ablauf speichern" for a finished card's steps. */
  saveFlow: BrowserPanePort["saveWorkflow"];
}

type HostPort = Pick<
  BrowserPanePort,
  "navigate" | "isDevOrigin" | "openExternally" | "saveWorkflow"
>;

const BrowserStepHostContext = createContext<BrowserStepHost | null>(null);

export function useBrowserStepHost(): BrowserStepHost | null {
  return useContext(BrowserStepHostContext);
}

/** The host over a port, a reveal of the pane and the tabs the pane has open right now. */
export function createBrowserStepHost(
  port: HostPort,
  reveal: () => void,
  tabs: () => readonly BrowserPaneTabView[]
): BrowserStepHost {
  const open = (target: BrowserShowTarget, navigateToUrl: boolean): void => {
    reveal();
    const tabId = browserShowTab(tabs(), target);
    if (tabId) void port.navigate({ action: "selectTab", tabId });
    else if (navigateToUrl) void port.navigate({ url: target.url });
  };
  return {
    show: (target) => open(target, false),
    pageOf: (target) => {
      const list = tabs();
      const tab = list.find((entry) => entry.id === browserShowTab(list, target));
      const title = tab?.title.trim();
      return tab && title ? { title, ...(tab.favicon ? { favicon: tab.favicon } : {}) } : null;
    },
    saveFlow: (stepIds, name, replace) => port.saveWorkflow(stepIds, name, replace),
    openLink: (url) => {
      void routeChatLink(url, port.isDevOrigin).then((route) => {
        if (route === "pane") open({ url }, true);
        else port.openExternally(url);
      });
    }
  };
}

export function BrowserStepHostProvider({
  port,
  reveal,
  tabs,
  children
}: {
  port: HostPort;
  reveal: () => void;
  tabs: readonly BrowserPaneTabView[];
  children: ReactNode;
}): JSX.Element {
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const revealRef = useRef(reveal);
  revealRef.current = reveal;
  const host = useMemo(
    () =>
      createBrowserStepHost(
        port,
        () => revealRef.current(),
        () => tabsRef.current
      ),
    [port]
  );
  return <BrowserStepHostContext.Provider value={host}>{children}</BrowserStepHostContext.Provider>;
}
