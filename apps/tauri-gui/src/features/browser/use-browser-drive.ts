/**
 * The dock's three actions: take the page ("Selbst steuern"), hand it back
 * ("Weiter") and Stop (the chat's own cancel). A refusal lands in the pane's
 * error line.
 */

import { useMemo } from "react";
import type { BrowserPanePort } from "./browser-pane-port.js";

export interface BrowserAgentControls {
  take: () => void;
  release: () => void;
  stop: () => void;
}

export function useBrowserDrive(
  port: Pick<BrowserPanePort, "drive" | "stopAgent">,
  onError: (reason: string) => void
): BrowserAgentControls {
  return useMemo(() => {
    const drive = (action: "take" | "release"): void => {
      void port.drive(action).then((reply) => {
        if (!reply.ok) onError(reply.reason);
      });
    };
    return {
      take: () => drive("take"),
      release: () => drive("release"),
      stop: () => void port.stopAgent()
    };
  }, [port, onError]);
}
