/**
 * The pane's "…" menu: new tab, find, workflows, before / after, downloads, DevTools, zoom, open in the
 * default browser, sign-ins and "Close browser". Pure: what is offered follows
 * from `input`, what happens goes through its callbacks.
 */

import type { MenuEntry } from "../../ui/primitives/Menu.js";
import { uiText } from "../../i18n/ui-text.js";

export interface BrowserMenuInput {
  /** A page is open. */
  hasPage: boolean;
  url: string;
  zoom: number;
  hasDownloads: boolean;
  /** The runtime kept a "before" of this page (`BrowserPaneView.baseline`). */
  hasBefore: boolean;
  /** The runtime offers the sign-in import (`cookieImport`). */
  hasSignIns: boolean;
  onNewTab: () => void;
  onFind: () => void;
  onWorkflows: () => void;
  onCompareBefore: () => void;
  onToggleDownloads: () => void;
  onToggleDevtools: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoomReset: () => void;
  onOpenExternally: () => void;
  onImportSignIns: () => void;
  onSignOut: () => void;
  onCloseBrowser: () => void;
}

export function browserMenuEntries(input: BrowserMenuInput): MenuEntry[] {
  const { hasPage } = input;
  return [
    {
      kind: "item",
      id: "new-tab",
      label: uiText("browser.pane.newTab"),
      icon: "plus",
      onSelect: input.onNewTab
    },
    {
      kind: "item",
      id: "find",
      label: uiText("browser.chrome.findInPage"),
      icon: "magnifying-glass",
      disabled: !hasPage,
      onSelect: input.onFind
    },
    {
      kind: "item",
      id: "workflows",
      label: uiText("browser.pane.workflows"),
      icon: "stack",
      onSelect: input.onWorkflows
    },
    ...(hasPage && input.hasBefore
      ? ([
          {
            kind: "item",
            id: "compare-before",
            label: uiText("browser.beforeAfter.menu"),
            icon: "columns",
            onSelect: input.onCompareBefore
          }
        ] satisfies MenuEntry[])
      : []),
    ...(hasPage && input.hasDownloads
      ? ([
          {
            kind: "item",
            id: "downloads",
            label: uiText("browser.downloads.title"),
            icon: "download-simple",
            onSelect: input.onToggleDownloads
          }
        ] satisfies MenuEntry[])
      : []),
    {
      kind: "item",
      id: "devtools",
      label: uiText("browser.devtools.title"),
      icon: "terminal",
      disabled: !hasPage,
      onSelect: input.onToggleDevtools
    },
    { kind: "separator", id: "zoom-separator" },
    {
      kind: "item",
      id: "zoom-in",
      label: uiText("browser.chrome.zoomIn"),
      icon: "plus",
      disabled: !hasPage,
      onSelect: input.onZoomIn
    },
    {
      kind: "item",
      id: "zoom-out",
      label: uiText("browser.chrome.zoomOut"),
      icon: "minus",
      disabled: !hasPage,
      onSelect: input.onZoomOut
    },
    {
      kind: "item",
      id: "zoom-reset",
      label: uiText("browser.chrome.zoomReset"),
      icon: "arrow-counter-clockwise",
      disabled: !hasPage || input.zoom === 1,
      onSelect: input.onZoomReset
    },
    {
      kind: "item",
      id: "open-externally",
      label: uiText("browser.chrome.openExternally"),
      icon: "globe",
      disabled: !/^https?:/.test(input.url),
      onSelect: input.onOpenExternally
    },
    ...(input.hasSignIns
      ? ([
          { kind: "separator", id: "cookies-separator" },
          {
            kind: "item",
            id: "import-cookies",
            label: uiText("browser.pane.importCookies"),
            icon: "key",
            onSelect: input.onImportSignIns
          },
          {
            kind: "item",
            id: "sign-out",
            label: uiText("browser.pane.signOutAll"),
            icon: "sign-out",
            onSelect: input.onSignOut
          }
        ] satisfies MenuEntry[])
      : []),
    { kind: "separator", id: "close-separator" },
    {
      kind: "item",
      id: "close-browser",
      label: uiText("browser.pane.close"),
      icon: "x",
      disabled: !hasPage,
      onSelect: input.onCloseBrowser
    }
  ];
}
