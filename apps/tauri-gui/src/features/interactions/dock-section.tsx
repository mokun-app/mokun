/**
 * What the composer dock tells the section it hosts: whether it is the open
 * one, and the tabs of the other waiting sections to place in its header.
 * Hosted bars stay mounted while hidden (an unsent answer survives a tab
 * switch) but only the open one owns the window shortcuts. Outside a dock the
 * defaults make the section stand alone and active.
 */

import { createContext, useContext, type ReactNode } from "react";

export interface DockSectionState {
  active: boolean;
  tabs: ReactNode;
}

const DockSectionContext = createContext<DockSectionState>({ active: true, tabs: null });

export const DockSectionProvider = DockSectionContext.Provider;

export function useDockSection(): DockSectionState {
  return useContext(DockSectionContext);
}
