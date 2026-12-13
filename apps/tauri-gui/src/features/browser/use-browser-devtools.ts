/**
 * The DevTools drawer's data. It asks while the drawer is open, when the
 * runtime's `logRevision` moves or the active tab changes, and hands the last
 * cursor back so an unchanged log costs one tiny answer. A tab or chat switch
 * forgets the old log and its cursor. Network rows fill in after they first
 * appear, so every newer answer replaces the rows rather than appending.
 */

import { useEffect, useRef, useState } from "react";
import type { DevtoolsLogs } from "../../domain/browser-devtools.js";
import type { BrowserPanePort } from "./browser-pane-port.js";

export interface BrowserDevtoolsState {
  logs: DevtoolsLogs | null;
  error: string | null;
}

export function useBrowserDevtools(
  port: Pick<BrowserPanePort, "devtools">,
  sessionId: string | null,
  tabId: string | undefined,
  logRevision: number
): BrowserDevtoolsState {
  const [state, setState] = useState<BrowserDevtoolsState>({ logs: null, error: null });
  const last = useRef<{ key: string; cursor: string } | null>(null);

  useEffect(() => {
    const key = `${sessionId ?? ""}|${tabId ?? ""}`;
    if (last.current?.key !== key) {
      last.current = null;
      setState({ logs: null, error: null });
    }
    let stale = false;
    const cursor = last.current?.cursor;
    void port
      .devtools({ ...(tabId ? { tabId } : {}), ...(cursor ? { cursor } : {}) })
      .then((answer) => {
        if (stale) return;
        if (answer.kind === "failed") {
          setState((current) => ({ ...current, error: answer.reason }));
          return;
        }
        last.current = { key, cursor: answer.kind === "logs" ? answer.logs.cursor : answer.cursor };
        if (answer.kind === "logs") setState({ logs: answer.logs, error: null });
        else setState((current) => ({ ...current, error: null }));
      });
    return () => {
      stale = true;
    };
  }, [port, sessionId, tabId, logRevision]);

  return state;
}
