/** The style measurement of a loaded page for a comparison: the website capture's page script, run in the verify page. */

import type { Page } from "playwright";

import type { RawPageCapture } from "../../design/design-website-page-script.js";
import { PAGE_SCRIPT } from "../../design/design-website-page-script.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { FINISH_ANIMATIONS_SCRIPT, settleFonts } from "./render-page.js";

/** Fonts settled and animations at their end state, so a fallback face or a half-faded element is not measured. */
export async function captureStyleProbe(page: Page): Promise<RawPageCapture | undefined> {
  try {
    await settleFonts(page);
    await page.evaluate(FINISH_ANIMATIONS_SCRIPT);
    return await page.evaluate<RawPageCapture>(PAGE_SCRIPT);
  } catch (error) {
    noteSuppressedError("style-probe.capture", error, "best-effort");
    return undefined;
  }
}
