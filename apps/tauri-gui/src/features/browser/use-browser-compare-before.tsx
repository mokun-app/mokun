/**
 * The state behind "Before / after": one question to the runtime
 * (`compareBefore`) when the user opens it; a newer question, a closed panel or
 * another chat drops an answer still on its way.
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { BrowserCompareBefore, type BeforeStatus } from "./BrowserCompareBefore.js";
import type { BrowserPanePort } from "./browser-pane-port.js";

export interface BrowserCompareBeforeControl {
  open: () => void;
  /** The panel over the page; null while it is closed. */
  panel: ReactNode | null;
}

export function useBrowserCompareBefore(
  mode: ThemeMode,
  port: Pick<BrowserPanePort, "compareBefore">,
  sessionId: string | null
): BrowserCompareBeforeControl {
  const [status, setStatus] = useState<BeforeStatus | null>(null);
  const latest = useRef(0);
  const close = useCallback((): void => {
    latest.current += 1;
    setStatus(null);
  }, []);
  useEffect(close, [sessionId, close]);
  const open = useCallback((): void => {
    const ticket = ++latest.current;
    setStatus({ phase: "running" });
    void port.compareBefore().then((outcome) => {
      if (ticket !== latest.current) return;
      if (outcome.kind === "compared") setStatus({ phase: "done", outcome });
      else if (outcome.kind === "failed") setStatus({ phase: "failed", message: outcome.message });
      else close();
    });
  }, [port, close]);
  const panel = status ? (
    <BrowserCompareBefore mode={mode} status={status} onClose={close} />
  ) : null;
  return { open, panel };
}
