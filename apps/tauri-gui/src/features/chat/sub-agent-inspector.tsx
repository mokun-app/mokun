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
}

const SubAgentInspectorContext = createContext<SubAgentInspectorPort | null>(null);

export function useSubAgentInspector(): SubAgentInspectorPort | null {
  return useContext(SubAgentInspectorContext);
}

/** Keeps one port identity while `open` changes, so rows do not re-render on every shell render. */
export function SubAgentInspectorProvider({
  shown,
  open,
  children
}: {
  shown: boolean;
  open: (agentId: string) => void;
  children: ReactNode;
}): JSX.Element {
  const latest = useRef(open);
  latest.current = open;
  const port = useMemo<SubAgentInspectorPort>(
    () => ({ shown, open: (agentId) => latest.current(agentId) }),
    [shown]
  );
  return (
    <SubAgentInspectorContext.Provider value={port}>{children}</SubAgentInspectorContext.Provider>
  );
}
