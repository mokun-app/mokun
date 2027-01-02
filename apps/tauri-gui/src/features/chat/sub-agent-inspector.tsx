/**
 * How a sub-agent surface (transcript row, desk-pet cup) opens an agent in
 * the right inspector's Agents tab. The shell owns the inspector's selection
 * and visibility (`inspectorCommands.openSubAgent`); surfaces only see this
 * port. Without one — or with the inspector collapsed — a transcript row
 * falls back to its detail dialog.
 */

import type { JSX, ReactNode } from "react";
import { createContext, useContext, useMemo, useRef } from "react";

export interface SubAgentInspectorPort {
  /** The inspector is on screen with an Agents tab to land on. */
  shown: boolean;
  open: (agentId: string) => void;
  /** Ends a running agent; false when it could not be stopped. */
  stop: (agentId: string) => Promise<boolean>;
}

const SubAgentInspectorContext = createContext<SubAgentInspectorPort | null>(null);

export function useSubAgentInspector(): SubAgentInspectorPort | null {
  return useContext(SubAgentInspectorContext);
}

/** Keeps one port identity while `open` and `stop` change, so rows do not re-render on every shell render. */
export function SubAgentInspectorProvider({
  shown,
  open,
  stop,
  children
}: {
  shown: boolean;
  open: (agentId: string) => void;
  stop: (agentId: string) => Promise<boolean>;
  children: ReactNode;
}): JSX.Element {
  const latest = useRef({ open, stop });
  latest.current = { open, stop };
  const port = useMemo<SubAgentInspectorPort>(
    () => ({
      shown,
      open: (agentId) => latest.current.open(agentId),
      stop: (agentId) => latest.current.stop(agentId)
    }),
    [shown]
  );
  return (
    <SubAgentInspectorContext.Provider value={port}>{children}</SubAgentInspectorContext.Provider>
  );
}
