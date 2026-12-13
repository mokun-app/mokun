/**
 * Gate for `ui/open-link` requests of an MCP App view: opened at once only
 * right after the person's own input, else after one confirmation showing the
 * whole address; requests while a confirmation is pending are dropped. A
 * confirmation belongs to the live frame: once the view is not `active`
 * (loading, failed, retried) or the card unmounts, nothing stays pending.
 */
import { useEffect, useRef, useState } from "react";
import { decideMcpAppOpenLink, hasRecentUserActivation } from "./mcp-app-host.js";

export interface McpAppLinkGate {
  pendingLink: string | null;
  request: (link: string) => void;
  confirm: () => void;
  cancel: () => void;
}

export function useMcpAppLinkGate(
  openExternal: (url: string) => void,
  active: boolean
): McpAppLinkGate {
  const [pendingLink, setPendingLink] = useState<string | null>(null);
  const pendingRef = useRef<string | null>(null);
  const lastActivatedOpenRef = useRef(0);
  const openRef = useRef(openExternal);
  openRef.current = openExternal;

  const setPending = (link: string | null): void => {
    pendingRef.current = link;
    setPendingLink(link);
  };
  const dropPendingRef = useRef(() => setPending(null));
  dropPendingRef.current = () => setPending(null);
  useEffect(() => {
    if (!active) dropPendingRef.current();
  }, [active]);
  useEffect(() => () => dropPendingRef.current(), []);
  return {
    pendingLink,
    request: (link) => {
      if (pendingRef.current !== null) return;
      // One gesture authorizes one open: a second request inside the same
      // activation window falls through to the confirmation.
      const now = Date.now();
      const activated = hasRecentUserActivation() && now - lastActivatedOpenRef.current > 1_000;
      const decision = decideMcpAppOpenLink(link, activated);
      if (decision === "open") {
        lastActivatedOpenRef.current = now;
        openRef.current(link);
      } else if (decision === "confirm") {
        setPending(link);
      }
    },
    confirm: () => {
      const link = pendingRef.current;
      setPending(null);
      if (link !== null) openRef.current(link);
    },
    cancel: () => setPending(null)
  };
}
