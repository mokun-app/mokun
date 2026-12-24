/**
 * Terminal tab strip state — Swift `TerminalTabStore`: each tab belongs to one
 * project folder and is named after it with a number from a monotonic counter
 * (a closed number is never reused), a new tab becomes active, closing the
 * active tab activates the last one.
 */

import { isSamePath } from "../../domain/workspace-path.js";

export interface TerminalTab {
  id: string;
  index: number;
  /** The project folder the tab's shell belongs to. */
  root: string;
}

export interface TerminalTabsState {
  tabs: TerminalTab[];
  activeId: string | null;
  nextIndex: number;
}

export function initialTerminalTabs(): TerminalTabsState {
  return { tabs: [], activeId: null, nextIndex: 1 };
}

export function addTerminalTab(state: TerminalTabsState, root: string): TerminalTabsState {
  const tab = { id: `terminal-${state.nextIndex}`, index: state.nextIndex, root };
  return { tabs: [...state.tabs, tab], activeId: tab.id, nextIndex: state.nextIndex + 1 };
}

export function closeTerminalTab(state: TerminalTabsState, id: string): TerminalTabsState {
  const tabs = state.tabs.filter((tab) => tab.id !== id);
  const activeId = state.activeId === id ? (tabs[tabs.length - 1]?.id ?? null) : state.activeId;
  return { ...state, tabs, activeId };
}

export function selectTerminalTab(state: TerminalTabsState, id: string): TerminalTabsState {
  return state.tabs.some((tab) => tab.id === id) ? { ...state, activeId: id } : state;
}

/** Brings a tab of `project` to the front, opening one when there is none; other projects' tabs stay. */
export function showTerminalProject(state: TerminalTabsState, project: string): TerminalTabsState {
  const active = state.tabs.find((tab) => tab.id === state.activeId);
  if (active && isSamePath(active.root, project)) return state;
  const own = state.tabs.filter((tab) => isSamePath(tab.root, project)).at(-1);
  return own ? { ...state, activeId: own.id } : addTerminalTab(state, project);
}

/** A tab's shell moved to another project's runtime: the tab takes its name. */
export function moveTerminalTab(
  state: TerminalTabsState,
  id: string,
  root: string
): TerminalTabsState {
  return { ...state, tabs: state.tabs.map((tab) => (tab.id === id ? { ...tab, root } : tab)) };
}

/** The project folder's name and the tab's number, which tells two tabs of one folder apart. */
export function terminalTabLabel(tab: Pick<TerminalTab, "index" | "root">): string {
  const parts = tab.root.split(/[\\/]/).filter(Boolean);
  return `${parts[parts.length - 1] ?? tab.root} ${tab.index}`;
}
