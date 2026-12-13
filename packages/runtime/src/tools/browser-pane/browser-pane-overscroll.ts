import type { BrowserContext } from "playwright";

/**
 * The pane streams frames of a headless Chromium. Chromium on macOS rubber-
 * bands a page past its ends on every wheel gesture; through a frame stream
 * the whole page then drags and springs back like lag. Every pane page stops
 * at its ends instead: `overscroll-behavior: none` on the root, adopted as a
 * constructed sheet so it never shows up in the page's DOM (agent reads,
 * the element picker) and needs no `<head>` to exist yet.
 */
export const OVERSCROLL_GUARD_SCRIPT = `(() => {
  if (typeof CSSStyleSheet !== "function" || !document.adoptedStyleSheets) return;
  const sheet = new CSSStyleSheet();
  sheet.replaceSync("html, body { overscroll-behavior: none !important; }");
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
})();`;

export async function installBrowserPaneOverscrollGuard(context: BrowserContext): Promise<void> {
  await context.addInitScript(OVERSCROLL_GUARD_SCRIPT);
}
