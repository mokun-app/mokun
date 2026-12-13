/**
 * A DevTools session of its own for one page's input-method and load control
 * (`Input.imeSetComposition`, `Page.stopLoading`). The pane's main session
 * belongs to the screencast and is replaced on every tab switch; commands of
 * these two domains need no state, so a cached second session per page does.
 */

import type { CDPSession, Page } from "playwright";
import { noteSuppressedError } from "../../utils/unknown-error.js";

const sessions = new WeakMap<Page, Promise<CDPSession>>();

export function pageCdp(page: Page): Promise<CDPSession> {
  let session = sessions.get(page);
  if (!session) {
    session = page.context().newCDPSession(page);
    sessions.set(page, session);
    session.catch((error: unknown) => {
      sessions.delete(page);
      noteSuppressedError("browser-pane-page-cdp.attach", error, "probe");
    });
  }
  return session;
}

/** Stop the page's navigation and sub-resource loads where they are. */
export async function stopPageLoading(page: Page): Promise<void> {
  await (await pageCdp(page)).send("Page.stopLoading");
}

/** The marked text of an input method's composition; the caret / selection is in UTF-16 units of `text`. */
export async function setPageComposition(
  page: Page,
  composition: { text: string; selectionStart?: number; selectionEnd?: number }
): Promise<void> {
  const end = composition.text.length;
  await (
    await pageCdp(page)
  ).send("Input.imeSetComposition", {
    text: composition.text,
    selectionStart: composition.selectionStart ?? end,
    selectionEnd: composition.selectionEnd ?? end
  });
}

/** End the composition: `text` is committed in place of the marked text; empty text cancels it. */
export async function endPageComposition(page: Page, text: string): Promise<void> {
  const cdp = await pageCdp(page);
  if (text) await cdp.send("Input.insertText", { text });
  else await cdp.send("Input.imeSetComposition", { text: "", selectionStart: 0, selectionEnd: 0 });
}
