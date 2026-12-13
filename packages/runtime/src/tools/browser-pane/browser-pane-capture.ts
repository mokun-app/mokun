/**
 * One side of a before / after comparison read from the pane's active tab: its
 * picture and the style measurements `compare_to` of `workspace_browser_verify`
 * counts (the website capture's page script), at the device the tab is shown
 * as. Read-only: nothing on the page is changed.
 */

import { PAGE_SCRIPT, type RawPageCapture } from "../../design/design-website-page-script.js";
import type { BaselineDevice } from "./browser-pane-baselines.js";
import { screenshotActiveTab } from "./browser-pane-host-state.js";
import type { BrowserPanePageSession } from "./browser-pane-page-session.js";
import type { BrowserPaneEmulationStatus, BrowserPaneViewport } from "./browser-pane-types.js";

export interface PaneCapture {
  /** As the pane state shows it (token values redacted). */
  url: string;
  title: string;
  device: BaselineDevice;
  viewport: BrowserPaneViewport;
  style: RawPageCapture;
  png: Buffer;
}

/** The kind of device a tab is shown as; none is the pane's own size. */
export function paneDeviceOf(emulation: BrowserPaneEmulationStatus | undefined): BaselineDevice {
  return emulation?.device ?? "desktop";
}

export async function capturePaneSide(
  session: BrowserPanePageSession,
  shownUrl: string
): Promise<PaneCapture> {
  const shot = await screenshotActiveTab(session);
  const style = await session.page.evaluate<RawPageCapture>(PAGE_SCRIPT);
  return {
    url: shownUrl,
    title: session.title,
    device: paneDeviceOf(session.emulation),
    viewport: { ...session.viewport },
    style,
    png: Buffer.from(shot.base64, "base64")
  };
}
