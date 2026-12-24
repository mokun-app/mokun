/**
 * The terminal tabs and their shells (Swift `TerminalTabStore` in the app state).
 * One store per app: the drawer only draws it, so project and mode switches keep
 * every tab and its shell.
 */

import { TerminalShell, type TerminalLaneFactory } from "./terminal-shell.js";
import {
  addTerminalTab,
  closeTerminalTab,
  initialTerminalTabs,
  moveTerminalTab,
  selectTerminalTab,
  showTerminalProject,
  type TerminalTabsState
} from "./terminal-tabs.js";

export class TerminalTabStore {
  private state = initialTerminalTabs();
  private readonly shells = new Map<string, TerminalShell>();
  private readonly listeners = new Set<() => void>();

  constructor(private readonly laneFor: TerminalLaneFactory) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): TerminalTabsState => this.state;

  shell(id: string): TerminalShell | undefined {
    return this.shells.get(id);
  }

  /** Folders with a tab whose shell has not ended. */
  liveRoots(): string[] {
    return this.state.tabs
      .filter((tab) => {
        const phase = this.shells.get(tab.id)?.phase;
        return phase === "starting" || phase === "running";
      })
      .map((tab) => tab.root);
  }

  show(project: string): void {
    this.update(showTerminalProject(this.state, project));
  }

  add(project: string): void {
    this.update(addTerminalTab(this.state, project));
  }

  select(id: string): void {
    this.update(selectTerminalTab(this.state, id));
  }

  close(id: string): void {
    this.shells.get(id)?.dispose();
    this.shells.delete(id);
    this.update(closeTerminalTab(this.state, id));
  }

  private update(next: TerminalTabsState): void {
    if (next === this.state) return;
    for (const tab of next.tabs) {
      if (this.shells.has(tab.id)) continue;
      this.shells.set(
        tab.id,
        new TerminalShell(tab.root, this.laneFor, (root) => this.shellChanged(tab.id, root))
      );
    }
    this.state = next;
    this.emit();
  }

  private shellChanged(id: string, root: string): void {
    this.state = moveTerminalTab(this.state, id, root);
    this.emit();
  }

  private emit(): void {
    this.listeners.forEach((listener) => listener());
  }
}
