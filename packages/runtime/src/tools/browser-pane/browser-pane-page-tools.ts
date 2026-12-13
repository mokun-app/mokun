/**
 * Two things the agent does for the page that a person would do in the
 * browser's own window: answer a page dialog (`dialog`) and hand files to a
 * file input or an open file chooser (`upload`). Both settle the page's
 * request through `BrowserPanePrompts.answer`, the path the user's answers take;
 * a passkey, a dropdown list and an HTTP sign-in stay the user's. The files
 * were vetted before (`vetUploadFiles`); this module only delivers them.
 */

import path from "node:path";
import type { Page } from "playwright";
import type { PaneActionOutcome } from "./browser-pane-actions.js";
import { answerAction, locateTarget, resolutionNote } from "./browser-pane-act-support.js";
import { guardedPageCall } from "./browser-pane-agent-guard.js";
import { withPaneDeadline } from "./browser-pane-deadline.js";
import { explainActionFailure } from "./browser-pane-failure.js";
import type { BrowserPanePageSession } from "./browser-pane-page-session.js";
import { conciseError } from "./browser-pane-text.js";
import type { BrowserPaneActionResult, BrowserPaneTarget } from "./browser-pane-types.js";

/** What the host lends: its action runner (settle, record, answer) and the live session. */
export interface BrowserPanePageToolsHost {
  act(
    run: (page: Page, session: BrowserPanePageSession) => Promise<PaneActionOutcome>
  ): Promise<BrowserPaneActionResult>;
  session(): BrowserPanePageSession;
}

/** Runs in the page: whether the element is a file input and whether it takes several files. */
function fileInputKind(element: { tagName?: string; type?: string; multiple?: boolean }): string {
  if (!element || element.tagName !== "INPUT" || element.type !== "file") return "";
  return element.multiple ? "multiple" : "single";
}

function namesOf(files: readonly string[]): string {
  return files.map((file) => path.basename(file)).join(", ");
}

async function uploadToChooser(
  session: BrowserPanePageSession,
  page: Page,
  files: readonly string[]
): Promise<PaneActionOutcome> {
  const chooser = session.prompts.find(page, "file");
  if (chooser?.kind !== "file") {
    return {
      ok: false,
      error:
        "No file chooser is open and no target was given. Click the page's upload button first, or pass target (the file input)."
    };
  }
  if (files.length > 1 && !chooser.multiple) {
    return { ok: false, error: `The file chooser takes one file; ${files.length} were given.` };
  }
  const answered = await session.prompts.answer(chooser.id, { accept: true, files: [...files] });
  if (!answered.ok) return { ok: false, error: answered.error };
  return {
    ok: true,
    label: `Uploaded ${namesOf(files)}`,
    detail: `Sent ${namesOf(files)} to the page's file chooser.`
  };
}

async function uploadToInput(
  session: BrowserPanePageSession,
  page: Page,
  target: BrowserPaneTarget,
  files: readonly string[]
): Promise<PaneActionOutcome> {
  const located = await locateTarget(page, target, session.viewport);
  if ("error" in located) return { ok: false, error: located.error };
  if (located.resolved.kind === "point") {
    return {
      ok: false,
      error: "upload needs the file input (ref, role+name, text or selector), not a point."
    };
  }
  const { locator } = located.resolved;
  try {
    const kind = await locator.first().evaluate(fileInputKind as (element: never) => string);
    if (!kind) {
      return {
        ok: false,
        error: `${located.label} is not a file input. Click the button that opens the chooser, then call upload without a target.`
      };
    }
    if (files.length > 1 && kind === "single") {
      return { ok: false, error: `${located.label} takes one file; ${files.length} were given.` };
    }
    await withPaneDeadline("action", (timeout) =>
      locator.first().setInputFiles([...files], { timeout })
    );
    return answerAction(
      page,
      `Uploaded ${namesOf(files)}`,
      locator,
      resolutionNote(located),
      `attached ${namesOf(files)}`
    );
  } catch (error) {
    return {
      ok: false,
      error: explainActionFailure("Upload failed", error, conciseError(error))
    };
  }
}

export class BrowserPanePageTools {
  constructor(private readonly host: BrowserPanePageToolsHost) {}

  /** Files to a file input (`target`) or, with none, to the file chooser the page has open. */
  upload(
    target: BrowserPaneTarget | undefined,
    files: readonly string[]
  ): Promise<BrowserPaneActionResult> {
    return this.host.act((page, session) =>
      target ? uploadToInput(session, page, target, files) : uploadToChooser(session, page, files)
    );
  }

  /** The active tab printed as a PDF. */
  pdf(): Promise<Buffer> {
    const session = this.host.session();
    return guardedPageCall(session, () => session.page.pdf({ printBackground: true }));
  }

  /** Answer the dialog that holds the active page (`alert`, `confirm`, `prompt`, `beforeunload`). */
  async dialog(accept: boolean, text: string | undefined): Promise<BrowserPaneActionResult> {
    const session = this.host.session();
    const open = session.prompts.blocking(session.page);
    if (open?.kind !== "dialog") {
      return this.host.act(() => Promise.resolve({ ok: false, error: "No page dialog is open." }));
    }
    const answered = await session.prompts.answer(open.id, {
      accept,
      ...(accept && text !== undefined ? { value: text } : {})
    });
    const verb = accept ? "Accepted" : "Dismissed";
    return this.host.act(() =>
      Promise.resolve(
        answered.ok
          ? {
              ok: true,
              label: `${verb} a ${open.dialog} dialog`,
              detail: `${verb} the ${open.dialog} dialog.`
            }
          : { ok: false, error: answered.error }
      )
    );
  }
}
