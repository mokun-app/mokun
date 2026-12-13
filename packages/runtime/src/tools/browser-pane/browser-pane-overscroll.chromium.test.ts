/**
 * The pane's pages stop at their ends: a wheel gesture past the bottom never
 * drags the page (Chromium's macOS rubber band), and the guard leaves no trace
 * in the page's DOM.
 */

import { afterEach, describe, expect, it } from "vitest";

import type { Browser } from "playwright";
import { loadPlaywrightModule } from "../browser-verify/playwright.js";
import { installBrowserPaneOverscrollGuard } from "./browser-pane-overscroll.js";

let browser: Browser | null = null;

afterEach(async () => {
  await browser?.close();
  browser = null;
});

describe.skipIf(process.env.MOKUN_SKIP_BROWSER_TESTS === "1")(
  "pane overscroll guard (Chromium)",
  () => {
    it("sets overscroll-behavior none on every page without touching its DOM", async () => {
      const playwright = await loadPlaywrightModule();
      if (!playwright) return;
      browser = await playwright.chromium.launch({ headless: true });
      const context = await browser.newContext({ viewport: { width: 400, height: 300 } });
      await installBrowserPaneOverscrollGuard(context);
      const page = await context.newPage();
      await page.goto(
        "data:text/html,<html><body><div style='height:900px'>tall</div></body></html>"
      );
      // A string: the runtime compiles without DOM types.
      const read: unknown = await page.evaluate(`({
        root: getComputedStyle(document.documentElement).overscrollBehaviorY,
        body: getComputedStyle(document.body).overscrollBehaviorY,
        styleTags: document.querySelectorAll("style, link[rel=stylesheet]").length,
        rootStyle: document.documentElement.getAttribute("style")
      })`);
      expect(read).toEqual({ root: "none", body: "none", styleTags: 0, rootStyle: null });
    }, 30_000);
  }
);
