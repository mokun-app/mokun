/**
 * Why the active page did not load: a main-frame navigation Chromium failed
 * (unreachable host, refused connection, a refusal by the network guard).
 * Kept per tab until a page commits; the pane state carries it as `loadError`
 * so a client can show the failure in place of the page. A navigation the user
 * stopped or a newer one superseded (`ERR_ABORTED`) is no failure.
 */

import type { Page } from "playwright";
import { redactBrowserPaneUrl } from "./browser-pane-url-redaction.js";
import type { BrowserPaneLoadError } from "./browser-pane-types.js";

/** Chromium's own error document: a committed navigation that is no page. */
const ERROR_DOCUMENT_SCHEME = "chrome-error:";
const ABORTED = "ERR_ABORTED";

/** `net::ERR_NAME_NOT_RESOLVED` → `ERR_NAME_NOT_RESOLVED`. */
function errorCode(errorText: string): string {
  return errorText.replace(/^net::/, "").trim();
}

export class BrowserPaneLoadErrors {
  private readonly errors = new WeakMap<Page, BrowserPaneLoadError>();

  of(page: Page): BrowserPaneLoadError | undefined {
    return this.errors.get(page);
  }

  fail(page: Page, error: { url: string; message: string; code?: string }): void {
    this.errors.set(page, { ...error, url: redactBrowserPaneUrl(error.url) });
  }

  /** The user put the failure aside (went back from a certificate warning); the page stays as it was. */
  clear(page: Page): void {
    this.errors.delete(page);
  }

  /** Follow the tab's own main-frame requests and commits. */
  track(page: Page): void {
    page.on("requestfailed", (request) => {
      if (!request.isNavigationRequest() || request.frame() !== page.mainFrame()) return;
      const code = errorCode(request.failure()?.errorText ?? "");
      if (!code || code === ABORTED) return;
      this.fail(page, {
        url: request.url(),
        message: `The page could not be loaded (${code}).`,
        code
      });
    });
    page.on("framenavigated", (frame) => {
      if (frame !== page.mainFrame()) return;
      if (!frame.url().startsWith(ERROR_DOCUMENT_SCHEME)) this.errors.delete(page);
    });
  }
}
