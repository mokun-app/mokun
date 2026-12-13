/** Reports from the editor to its owner: unsaved tabs, and the last tab closing. */

import { useEffect, useRef } from "react";
import type { TabsState } from "./editor-tabs.js";

const SEPARATOR = "\u0000";

export function useUnsavedReport(
  tabs: TabsState,
  onChange: ((paths: readonly string[]) => void) | undefined
): void {
  const key = tabs.tabs
    .filter((tab) => tab.dirty)
    .map((tab) => tab.path)
    .join(SEPARATOR);
  const latest = useRef(onChange);
  latest.current = onChange;
  useEffect(() => {
    latest.current?.(key === "" ? [] : key.split(SEPARATOR));
  }, [key]);
}

/** Closing the last tab hides the panel (Swift `WorkspaceEditorStore`). */
export function useHideOnLastTabClosed(tabCount: number, onClose: (() => void) | undefined): void {
  const previous = useRef(tabCount);
  const latest = useRef(onClose);
  latest.current = onClose;
  useEffect(() => {
    if (previous.current > 0 && tabCount === 0) latest.current?.();
    previous.current = tabCount;
  }, [tabCount]);
}
