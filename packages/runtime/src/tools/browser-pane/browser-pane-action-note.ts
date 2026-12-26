/**
 * What navigation and actions leave behind for the clients: the caption of the
 * last one (`BrowserPaneState.lastAction`) and how often the agent opened a
 * page while nobody watched (`BrowserPaneState.revealSeq`). Every change is
 * announced.
 */

import type { PaneNavigationHooks } from "./browser-pane-navigation.js";
import type { BrowserPaneActor, BrowserPaneState } from "./browser-pane-types.js";

export class BrowserPaneActionNote implements PaneNavigationHooks {
  private last: BrowserPaneState["lastAction"];
  private reveals = 0;

  constructor(private readonly onChange: () => void) {}

  get lastAction(): BrowserPaneState["lastAction"] {
    return this.last;
  }

  get revealSeq(): number {
    return this.reveals;
  }

  readonly reveal = (): void => {
    this.reveals += 1;
  };

  readonly record = (actor: BrowserPaneActor, label: string): void => {
    this.last = { actor, label, at: Date.now() };
    this.onChange();
  };

  readonly notify = (): void => this.onChange();

  /** The browser closed: its last action is no longer news. */
  forget(): void {
    this.last = undefined;
  }
}
