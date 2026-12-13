import type { Page } from "playwright";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { racePageRead } from "./browser-pane-page-state.js";
import { BROWSER_PANE_RENDER_SCALE } from "./browser-pane-screencast.js";
import {
  BROWSER_PANE_DEFAULT_VIEWPORT,
  BROWSER_PANE_MAX_VIEWPORT_SIDE,
  BROWSER_PANE_MIN_VIEWPORT_SIDE,
  type BrowserPaneViewport
} from "./browser-pane-types.js";

export interface BrowserPaneDisplay {
  viewport: BrowserPaneViewport;
  deviceScaleFactor: number;
}

/** Clamp a requested pane viewport to sane CSS-pixel bounds. */
export function clampBrowserPaneDisplay(input: {
  width: number;
  height: number;
  deviceScaleFactor?: number;
}): BrowserPaneDisplay {
  const dim = (value: number, fallback: number): number =>
    Number.isFinite(value)
      ? Math.max(
          BROWSER_PANE_MIN_VIEWPORT_SIDE,
          Math.min(BROWSER_PANE_MAX_VIEWPORT_SIDE, Math.round(value))
        )
      : fallback;
  const scale = input.deviceScaleFactor;
  return {
    viewport: {
      width: dim(input.width, BROWSER_PANE_DEFAULT_VIEWPORT.width),
      height: dim(input.height, BROWSER_PANE_DEFAULT_VIEWPORT.height)
    },
    deviceScaleFactor:
      typeof scale === "number" && Number.isFinite(scale)
        ? Math.max(1, Math.min(BROWSER_PANE_RENDER_SCALE, scale))
        : 1
  };
}

/**
 * The size and scale a page reports for its own window, for a browser the pane does not size;
 * undefined while it reports none (a page that is navigating answers late or never).
 */
export async function readPageDisplay(page: Page): Promise<BrowserPaneDisplay | undefined> {
  const read = page
    .evaluate<number[]>("[innerWidth, innerHeight, devicePixelRatio]")
    .then(([width, height, deviceScaleFactor]) =>
      width && height
        ? { viewport: { width, height }, deviceScaleFactor: deviceScaleFactor || 1 }
        : undefined
    )
    .catch((error: unknown) => {
      noteSuppressedError("browser-pane-display.read", error, "probe");
      return undefined;
    });
  return racePageRead(read);
}
