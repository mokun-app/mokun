/**
 * Opens the browser pane when the agent opened a page while it was hidden
 * (runtime `browserPane.revealSeq`, decided by `observeBrowserReveal`).
 */

import { useEffect, useRef } from "react";
import {
  INITIAL_BROWSER_REVEAL,
  observeBrowserReveal,
  readBrowserPane
} from "../domain/browser-pane.js";

export function useBrowserReveal(
  browserPaneScalar: unknown,
  sessionId: string | null,
  openBrowser: () => void
): void {
  const memory = useRef(INITIAL_BROWSER_REVEAL);
  const revealSeq = readBrowserPane(browserPaneScalar)?.revealSeq ?? 0;
  const open = useRef(openBrowser);
  open.current = openBrowser;
  useEffect(() => {
    const next = observeBrowserReveal(memory.current, sessionId, revealSeq);
    memory.current = next.memory;
    if (next.open) open.current();
  }, [sessionId, revealSeq]);
}
