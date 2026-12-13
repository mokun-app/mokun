import type { BrowserContext, Page } from "playwright";
import { captureDeckSheets, type DeckProbe, type DeckSheets } from "./deck-sheet.js";
import type { BrowserVerifyPage } from "./evaluate.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

export async function captureScreenshotWithScrollSettle(
  page: BrowserVerifyPage,
  screenshotPath: string
): Promise<string | undefined> {
  // Settle reveal-on-scroll animations before the shot. Sites add their
  // "visible" classes from IntersectionObserver callbacks with staggered
  // timeouts; a fullPage screenshot taken straight after load catches the
  // tail of that animation half-faded. The model then chases an element
  // that is only "broken" inside the screenshot — an endless fix→verify
  // loop. Walk the viewport through the page so every observer fires,
  // then give staggers a beat to finish. Each step jumps ("instant"): a page
  // with `scroll-behavior: smooth` would otherwise only start animating
  // before the next step overtakes it, and no observer would fire.
  try {
    // String form: this file compiles without DOM libs (page code runs in
    // the browser, not in Node).
    await page.evaluate(
      `(async () => {
            const height = Math.max(
              document.body ? document.body.scrollHeight : 0,
              document.documentElement ? document.documentElement.scrollHeight : 0
            );
            const step = Math.max(200, Math.floor(window.innerHeight * 0.8));
            for (let y = 0; y <= height; y += step) {
              window.scrollTo({ top: y, left: 0, behavior: "instant" });
              await new Promise((resolve) => setTimeout(resolve, 60));
            }
            window.scrollTo({ top: 0, left: 0, behavior: "instant" });
          })()`
    );
    await page.waitForTimeout(900);
  } catch (error) {
    // best-effort — screenshot still gets taken
    noteSuppressedError("screenshot.captureScreenshotWithScrollSettle", error);
  }
  try {
    await page.screenshot?.({ path: screenshotPath, fullPage: true });
    return screenshotPath;
  } catch (error) {
    noteSuppressedError("screenshot.captureScreenshotWithScrollSettle", error, "probe");
    return undefined;
  }
}

/** The run's screenshot: a deck page gets numbered contact sheets of every slide, anything else one full-page shot. */
export async function captureVerifyScreenshot(input: {
  page: Page;
  verifyPage: BrowserVerifyPage;
  context: BrowserContext;
  deck: DeckProbe | null;
  /** The caller named a slide: its screenshot is the page as it stands, not the sheets. */
  slideAsked: boolean;
  /** A device view loads a page at that screen's size; sheets are the stage's own size. */
  deviceView: boolean;
  target: string;
}): Promise<{ path: string | undefined; sheets?: DeckSheets }> {
  const { deck, target } = input;
  if (deck && !input.slideAsked && !input.deviceView) {
    const sheets = await captureDeckSheets(input.page, input.context, deck, target);
    if (sheets) return { path: sheets.paths[0], sheets };
  }
  return { path: await captureScreenshotWithScrollSettle(input.verifyPage, target) };
}
