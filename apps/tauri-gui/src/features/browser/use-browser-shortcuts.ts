/**
 * What the pane's own browser shortcuts do (`domain/browser-pane-keys.ts`):
 * focus the address field, reload, history, find and zoom, and the way out of
 * the page to the pane's chrome.
 */

import { useCallback, type KeyboardEvent, type RefObject } from "react";
import { isDevtoolsChord, zoomStep, type BrowserShortcut } from "../../domain/browser-pane-keys.js";
import type { BrowserNavigateParams } from "./browser-pane-port.js";

export function useBrowserShortcuts(input: {
  addressRef: RefObject<HTMLInputElement | null>;
  zoom: number;
  navigate: (params: BrowserNavigateParams) => void;
  openFind: () => void;
  setZoom: (level: number) => void;
  toggleDevtools: () => void;
}): (shortcut: BrowserShortcut) => void {
  const { addressRef, zoom, navigate, openFind, setZoom, toggleDevtools } = input;
  return useCallback(
    (shortcut) => {
      switch (shortcut) {
        case "address":
        case "leavePage":
          addressRef.current?.focus();
          return;
        case "reload":
          navigate({ action: "reload" });
          return;
        case "back":
        case "forward":
          navigate({ action: shortcut });
          return;
        case "find":
          openFind();
          return;
        case "zoomIn":
          setZoom(zoomStep(zoom, 1));
          return;
        case "zoomOut":
          setZoom(zoomStep(zoom, -1));
          return;
        case "zoomReset":
          setZoom(1);
          return;
        case "devtools":
          toggleDevtools();
          return;
      }
    },
    [addressRef, zoom, navigate, openFind, setZoom, toggleDevtools]
  );
}

/** The chord from the pane's chrome (the page and the drawer route it through `onShortcut`). */
export function devtoolsChordHandler(toggle: () => void): (event: KeyboardEvent) => void {
  return (event) => {
    if (!isDevtoolsChord(event)) return;
    event.preventDefault();
    toggle();
  };
}
