/**
 * Tab actions of the pane — a new tab, selecting and closing one — for the
 * agent and the user alike. The host lends what they share with its other
 * actions (the live session, the browser launch, navigation, the answer).
 */

import { conciseError } from "./browser-pane-actions.js";
import { openTabStep, tabStep } from "./browser-pane-host-state.js";
import type { BrowserPanePageSession } from "./browser-pane-page-session.js";
import type { BrowserPaneNavigateOptions } from "./browser-pane-navigation.js";
import type { BrowserPaneActionResult, BrowserPaneActor } from "./browser-pane-types.js";

export const NO_PAGE_ERROR = "No page is open in the browser. Navigate to a URL first.";

export interface BrowserPaneTabsHost {
  live(): BrowserPanePageSession | null;
  /** Launch the browser when it is not running. */
  ensure(): Promise<BrowserPanePageSession>;
  arm(): void;
  navigate(
    url: string,
    actor: BrowserPaneActor,
    options: BrowserPaneNavigateOptions
  ): Promise<BrowserPaneActionResult>;
  refresh(session: BrowserPanePageSession): Promise<void>;
  record(actor: BrowserPaneActor, label: string): void;
  notify(): void;
  result(
    session: BrowserPanePageSession | null,
    fields: { ok: boolean; detail?: string; error?: string }
  ): BrowserPaneActionResult;
}

export class BrowserPaneTabs {
  constructor(private readonly host: BrowserPaneTabsHost) {}

  /** A new tab, made active; opens `url` when given (the first tab launches the browser). */
  async open(
    url: string | undefined,
    actor: BrowserPaneActor,
    options: BrowserPaneNavigateOptions
  ): Promise<BrowserPaneActionResult> {
    const { host } = this;
    const session = host.live();
    if (!session) {
      if (url) return host.navigate(url, actor, options);
      try {
        await host.ensure();
      } catch (error) {
        return host.result(null, {
          ok: false,
          error: `The browser could not start: ${conciseError(error)}`
        });
      }
      return host.result(host.live(), { ok: true });
    }
    host.arm();
    const opened = await openTabStep(session);
    if (!opened.ok) return host.result(session, opened);
    host.notify();
    if (url) return host.navigate(url, actor, options);
    if (actor === "agent") host.record(actor, "Opened a new tab");
    return host.result(session, { ok: true });
  }

  async select(
    id: string,
    actor: BrowserPaneActor,
    kind: "select" | "close"
  ): Promise<BrowserPaneActionResult> {
    const { host } = this;
    const session = host.live();
    if (!session) return host.result(null, { ok: false, error: NO_PAGE_ERROR });
    host.arm();
    const step = await tabStep(session, id, kind);
    if (!step.ok) return host.result(session, step);
    const live = host.live();
    if (live) await host.refresh(live);
    if (actor === "agent") host.record(actor, kind === "select" ? "Switched tab" : "Closed a tab");
    host.notify();
    return host.result(live, { ok: true });
  }
}
