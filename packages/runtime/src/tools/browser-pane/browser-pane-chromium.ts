import type { Browser } from "playwright";
import { launchChromiumEnsured } from "../browser-verify/chromium-install.js";
import { loadPlaywrightModule } from "../browser-verify/playwright.js";
import { BROWSER_PANE_RENDER_SCALE } from "./browser-pane-screencast.js";

/**
 * Rendered at the highest client scale from the start, so frames stay sharp
 * whoever opens the page first. Site isolation is off in this headless build
 * unless asked for, and the pane holds the user's real sign-ins: a page must
 * not share a process with the sites it embeds.
 */
const CHROMIUM_LAUNCH_OPTIONS = {
  headless: true,
  args: [`--force-device-scale-factor=${BROWSER_PANE_RENDER_SCALE}`, "--site-per-process"]
};

/** One headless Chromium; installs it once when the first launch fails. */
export async function launchChromium(): Promise<Browser> {
  const playwright = await loadPlaywrightModule();
  if (!playwright) throw new Error("Playwright is not installed in the Mokun runtime.");
  return await launchChromiumEnsured(playwright, CHROMIUM_LAUNCH_OPTIONS);
}
