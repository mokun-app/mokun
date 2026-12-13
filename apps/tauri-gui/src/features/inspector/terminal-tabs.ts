/**
 * Terminal tab strip state — Swift `TerminalTabStore`: tabs numbered
 * "shell N" from a monotonic counter (a closed number is never reused), a
 * new tab becomes active, closing the active tab activates the last one.
 * Each tab owns one independent shell session in the view.
 */

export interface TerminalTab {
  id: string;
  index: number;
}

export interface TerminalTabsState {
  tabs: TerminalTab[];
  activeId: string | null;
  nextIndex: number;
}

export function initialTerminalTabs(): TerminalTabsState {
  return addTerminalTab({ tabs: [], activeId: null, nextIndex: 1 });
}

export function addTerminalTab(state: TerminalTabsState): TerminalTabsState {
  const tab = { id: `terminal-${state.nextIndex}`, index: state.nextIndex };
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

/** Swift tab label: "shell N" (the tab's login shell is the user's own). */
export function terminalTabLabel(index: number): string {
  return `shell ${index}`;
}
