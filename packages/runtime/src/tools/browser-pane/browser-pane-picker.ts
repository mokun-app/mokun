/**
 * The user's element picking on the active tab: while active, pointer moves
 * highlight the element under the pointer instead of hovering it, a click
 * never reaches the page, Escape ends picking. The host runs every call in
 * its input order (`BrowserPaneHost.inOrder`).
 */

import {
  clearPickHighlight,
  describeElementAt,
  highlightElementAt,
  type PickScope
} from "./browser-pane-pick.js";
import type { PickedElement } from "./browser-pane-pick-reference.js";
import type { BrowserPaneUserInput } from "./browser-pane-types.js";

/** The slice of the page session picking drives. */
export interface PickerSession {
  readonly pickScope: PickScope | undefined;
}

export class BrowserPanePicker {
  active = false;

  /** What picking did with a user event: nothing, consumed it, or ended (Escape). */
  async input(
    session: PickerSession,
    event: BrowserPaneUserInput
  ): Promise<"passed" | "consumed" | "ended"> {
    if (!this.active) return "passed";
    switch (event.kind) {
      case "move":
        if (session.pickScope) await highlightElementAt(session.pickScope, event.x, event.y);
        return "consumed";
      case "click":
      case "down":
      case "up":
        return "consumed";
      case "key":
        if (event.key !== "Escape") return "passed";
        await this.stop(session);
        return "ended";
      default:
        return "passed";
    }
  }

  async stop(session: PickerSession | null): Promise<void> {
    if (!this.active) return;
    this.active = false;
    if (session?.pickScope) await clearPickHighlight(session.pickScope);
  }

  /** The element at a viewport point; picking ends when there is one. */
  async pick(session: PickerSession, x: number, y: number): Promise<PickedElement | null> {
    if (!session.pickScope) throw new Error("The page is not ready yet.");
    const element = await describeElementAt(session.pickScope, x, y);
    if (element) await this.stop(session);
    return element;
  }
}
