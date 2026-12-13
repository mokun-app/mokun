/**
 * Screenshots of part of the page and at a reduced size: `screenshot` with
 * `region` and / or `scale`.
 *
 * Contract
 * - `zoomedScreenshot` captures the active tab's viewport, cropped to
 *   `options.region` (viewport CSS px, the coordinates click / hover use) and
 *   sized by `options.scale` (0.1 to 1, the share of the captured device-pixel
 *   size; default 1). The capture is taken at the page's device scale, so a small
 *   area is read sharper than the full screenshot, not blown up, and `scale` 0.5
 *   on a 2x page is the CSS-px size.
 * - It returns the `PaneScreenshot` the plain screenshot path returns (PNG,
 *   `width` / `height` of the returned image), so saving it and attaching it for
 *   vision (`screenshotResult` in the tool handler) need nothing new. `region`
 *   names the viewport CSS-px area the image covers (the whole viewport when none
 *   was asked, the cut one when the request reached outside it): a point at
 *   (px, py) of the image lies at (region.x + px * region.width / width,
 *   region.y + py * region.height / height) in the viewport.
 * - A region reaching outside the viewport is cut to it; a region with no area
 *   left after the cut is an error.
 * - The capture goes through the same `page.screenshot` as the plain path, so a
 *   running screencast sees no more than it does for that one.
 *
 * Failure messages the model sees: "The region lies outside the page's
 * viewport (WxH)." and "The screenshot could not be taken: …" (the capture
 * timeout of the plain screenshot, first line).
 */

import type { Page } from "playwright";
import { withPaneDeadline } from "./browser-pane-deadline.js";
import type { PaneScreenshot } from "./browser-pane-host-state.js";
import { pngDimensions } from "./browser-pane-screencast.js";
import { conciseError } from "./browser-pane-text.js";
import type { BrowserPaneRegion, BrowserPaneViewport } from "./browser-pane-types.js";

export interface BrowserPaneZoomOptions {
  region?: BrowserPaneRegion;
  scale?: number;
}

/**
 * Smallest region side in CSS px worth a capture; a sliver below one pixel has no content.
 * @provenance contract
 */
const MIN_REGION_SIDE = 1;

/** The part of `region` inside the viewport; undefined when nothing of it is. */
export function clipRegionToViewport(
  region: BrowserPaneRegion,
  viewport: BrowserPaneViewport
): BrowserPaneRegion | undefined {
  const left = Math.max(0, region.x);
  const top = Math.max(0, region.y);
  const right = Math.min(viewport.width, region.x + region.width);
  const bottom = Math.min(viewport.height, region.y + region.height);
  if (right - left < MIN_REGION_SIDE || bottom - top < MIN_REGION_SIDE) return undefined;
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** Takes `clip` (CSS px) at device pixels; the default is Playwright's capture. */
export type RegionCapture = (clip: BrowserPaneRegion) => Promise<Buffer>;

async function capture(page: Page, clip: BrowserPaneRegion, own?: RegionCapture): Promise<Buffer> {
  try {
    return await withPaneDeadline("read", (timeout) =>
      own ? own(clip) : page.screenshot({ type: "png", scale: "device", clip, timeout })
    );
  } catch (error) {
    throw new Error(`The screenshot could not be taken: ${conciseError(error)}`);
  }
}

async function downscale(png: Buffer, scale: number): Promise<Buffer> {
  const size = pngDimensions(png);
  if (!size) return png;
  const { default: sharp } = await import("sharp");
  return await sharp(png)
    .resize(
      Math.max(1, Math.round(size.width * scale)),
      Math.max(1, Math.round(size.height * scale)),
      {
        fit: "fill"
      }
    )
    .png()
    .toBuffer();
}

export async function zoomedScreenshot(
  page: Page,
  viewport: BrowserPaneViewport,
  options: BrowserPaneZoomOptions,
  ownCapture?: RegionCapture
): Promise<PaneScreenshot> {
  const whole: BrowserPaneRegion = { x: 0, y: 0, width: viewport.width, height: viewport.height };
  const region = options.region ? clipRegionToViewport(options.region, viewport) : whole;
  if (!region) {
    throw new Error(
      `The region lies outside the page's viewport (${viewport.width}x${viewport.height}).`
    );
  }
  const scale = Math.min(1, Math.max(0.1, options.scale ?? 1));
  const captured = await capture(page, region, ownCapture);
  const png = scale < 1 ? await downscale(captured, scale) : captured;
  const size = pngDimensions(png) ?? {
    width: Math.round(region.width),
    height: Math.round(region.height)
  };
  return { mime: "image/png", base64: png.toString("base64"), ...size, region };
}
