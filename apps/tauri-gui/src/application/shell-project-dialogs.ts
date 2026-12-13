/** The project dialogs the shell hosts: New project. */

import type { AppShellState } from "./app-shell-store.js";

export function shellNewProjectSet(state: AppShellState, open: boolean): AppShellState {
  return state.newProjectOpen === open ? state : { ...state, newProjectOpen: open };
}
