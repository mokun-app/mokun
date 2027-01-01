/**
 * The pane's newer agent actions — hover, drag, set_value, find, viewport —
 * wired onto the host's action runner. Each one calls the module that owns it
 * (`browser-pane-pointer.ts`, `-form.ts`, `-find.ts`, `-emulation.ts`); this
 * class only supplies the live page and the pane's viewport, and answers the
 * way every host action does.
 */

import type { Page } from "playwright";
import type { PaneActionOutcome } from "./browser-pane-actions.js";
import { emulateViewport } from "./browser-pane-emulation.js";
import {
  findOnPage,
  type BrowserPaneFindQuery,
  type BrowserPaneFindResult
} from "./browser-pane-find.js";
import { setFieldValue } from "./browser-pane-form.js";
import type { BrowserPanePageSession } from "./browser-pane-page-session.js";
import { BrowserPanePageTools } from "./browser-pane-page-tools.js";
import { dragTarget, hoverTarget } from "./browser-pane-pointer.js";
import type {
  BrowserPaneActionResult,
  BrowserPaneEmulation,
  BrowserPaneFieldValue,
  BrowserPaneTarget
} from "./browser-pane-types.js";

/** What the host lends: its action runner (settle, record, answer) and the live session. */
export interface BrowserPaneInteractionsHost {
  act(
    run: (page: Page, session: BrowserPanePageSession) => Promise<PaneActionOutcome>
  ): Promise<BrowserPaneActionResult>;
  session(): BrowserPanePageSession;
}

export class BrowserPaneInteractions {
  /** upload, the answer to a page dialog and the PDF of the page. */
  readonly pageTools: BrowserPanePageTools;

  constructor(private readonly host: BrowserPaneInteractionsHost) {
    this.pageTools = new BrowserPanePageTools(host);
  }

  hover(target: BrowserPaneTarget): Promise<BrowserPaneActionResult> {
    return this.host.act((page, session) => hoverTarget(page, target, session.viewport));
  }

  drag(from: BrowserPaneTarget, to: BrowserPaneTarget): Promise<BrowserPaneActionResult> {
    return this.host.act((page, session) => dragTarget(page, from, to, session.viewport));
  }

  setValue(
    target: BrowserPaneTarget,
    value: BrowserPaneFieldValue
  ): Promise<BrowserPaneActionResult> {
    return this.host.act((page, session) => setFieldValue(page, target, value, session.viewport));
  }

  async find(query: BrowserPaneFindQuery): Promise<BrowserPaneFindResult> {
    return await findOnPage(this.host.session().page, query);
  }

  emulate(options: BrowserPaneEmulation): Promise<BrowserPaneActionResult> {
    return this.host.act((_page, session) => emulateViewport(session, options));
  }

  /** The user's device choice: no agent caption, same result as the agent's `viewport` action. */
  showAs(preset: NonNullable<BrowserPaneEmulation["preset"]>): Promise<BrowserPaneActionResult> {
    return this.host.act(async (_page, session) => {
      const outcome = await emulateViewport(session, { preset });
      delete outcome.label;
      return outcome;
    });
  }
}
