import { EventEmitter } from "node:events";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { BrowserPaneLoadErrors } from "./browser-pane-load-errors.js";

function fakePage() {
  const events = new EventEmitter();
  const main = { url: () => "https://shop.test/" };
  const page = {
    mainFrame: () => main,
    on: (name: string, handler: (...args: unknown[]) => void) => events.on(name, handler)
  } as unknown as Page;
  const fail = (errorText: string, options: { navigation?: boolean; frame?: unknown } = {}) =>
    events.emit("requestfailed", {
      isNavigationRequest: () => options.navigation ?? true,
      frame: () => options.frame ?? main,
      url: () => "https://shop.test/pay?token=abc123secret",
      failure: () => ({ errorText })
    });
  const commit = (url: string) =>
    events.emit("framenavigated", { ...main, url: () => url, __main: true });
  return { page, main, events, fail, commit };
}

describe("BrowserPaneLoadErrors", () => {
  it("keeps the failed main-frame navigation with its code until a page commits", () => {
    const { page, main, events, fail } = fakePage();
    const errors = new BrowserPaneLoadErrors();
    errors.track(page);
    fail("net::ERR_NAME_NOT_RESOLVED");
    expect(errors.of(page)).toMatchObject({
      code: "ERR_NAME_NOT_RESOLVED",
      message: "The page could not be loaded (ERR_NAME_NOT_RESOLVED)."
    });
    // Chromium's own error document is no recovery.
    events.emit(
      "framenavigated",
      Object.assign(main, { url: () => "chrome-error://chromewebdata/" })
    );
    expect(errors.of(page)).toBeDefined();
    events.emit("framenavigated", Object.assign(main, { url: () => "https://shop.test/ok" }));
    expect(errors.of(page)).toBeUndefined();
  });

  it("redacts token values in the address", () => {
    const { page, fail } = fakePage();
    const errors = new BrowserPaneLoadErrors();
    errors.track(page);
    fail("net::ERR_CONNECTION_REFUSED");
    expect(errors.of(page)?.url).not.toContain("abc123secret");
  });

  it("ignores sub-resources, other frames and a navigation that was stopped", () => {
    const { page, fail } = fakePage();
    const errors = new BrowserPaneLoadErrors();
    errors.track(page);
    fail("net::ERR_CONNECTION_REFUSED", { navigation: false });
    fail("net::ERR_CONNECTION_REFUSED", { frame: {} });
    fail("net::ERR_ABORTED");
    expect(errors.of(page)).toBeUndefined();
  });
});
