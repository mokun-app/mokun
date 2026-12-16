/**
 * Showing the active tab as another device or appearance: the `viewport`
 * action, the way a browser's device toolbar does. Pane-side only: the page
 * renders at another size / color scheme while the user's own pane size and the
 * screencast keep working.
 *
 * Contract
 * - Emulation belongs to a TAB (`BrowserPanePageSession` keeps one
 *   `BrowserPaneEmulationStatus` per page). It survives navigations and the user
 *   resizing the pane, goes with the tab when it is switched away and back, and
 *   is inherited by popups the tab opens; a tab the user or agent opens blank
 *   starts without it.
 * - `emulateViewport` turns `options` into the tab's next status
 *   (`resolveEmulation`):
 *   - `preset: "mobile"` = 375x812, `"tablet"` = 768x1024: a mobile viewport
 *     (`isMobile`: the page's `<meta name=viewport>` applies), touch emulation
 *     (`maxTouchPoints`, `(pointer: coarse)`, `(hover: none)`) and an Android
 *     Chrome user agent with matching client hints. `width` + `height` next to a
 *     preset resize that device.
 *   - `width` + `height` alone = a custom CSS-px viewport; a tab already shown as
 *     mobile / tablet keeps that device and is only resized.
 *   - `preset: "desktop"` = 1280x800 (the Design preview's desktop) without
 *     touch, however narrow the pane is.
 *   - `preset: "fit"` removes the device and the color scheme and returns to the
 *     pane's own size; a `colorScheme` given with it still applies.
 *   - `colorScheme` alone sets `prefers-color-scheme` and leaves the size.
 * - Sizes outside the allowed side range are refused, never clamped.
 * - Agent clicks and the user's pane input keep working in the emulated CSS px
 *   (`BrowserPaneState.viewport` and every frame's `width` / `height` carry
 *   them); screenshots are taken from the emulated render (`captureViewportPng`).
 *   Clicks stay mouse events: the page sees a coarse pointer and touch support,
 *   not `touchstart`.
 *
 * Mechanism
 * - Chromium keeps one device-metrics override per DevTools session and the
 *   last writer wins; Playwright's own session writes it on `setViewportSize`
 *   and on every `page.screenshot`. So the page's size is set through
 *   Playwright first (it knows the size), then this module's override goes on
 *   top with the mobile flag. Identical re-sends are no-ops, therefore a
 *   clobber by Playwright is undone by clearing and re-sending (`restore`).
 */

import type { CDPSession, Page } from "playwright";
import { DESIGN_DEVICE_PRESETS } from "../../design/design-devices.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import type { PaneActionOutcome } from "./browser-pane-actions.js";
import type { BrowserPanePageSession } from "./browser-pane-page-session.js";
import { pngDimensions } from "./browser-pane-screencast.js";
import {
  BROWSER_PANE_MAX_VIEWPORT_SIDE,
  BROWSER_PANE_MIN_VIEWPORT_SIDE,
  type BrowserPaneEmulation,
  type BrowserPaneEmulationStatus,
  type BrowserPaneRegion,
  type BrowserPaneViewport
} from "./browser-pane-types.js";

type Device = NonNullable<BrowserPaneEmulationStatus["device"]>;
type TouchDevice = Exclude<Device, "custom">;

/**
 * The preset devices' CSS-px viewports (a current phone, a 4:3 tablet).
 * @provenance design
 */
const PRESET_VIEWPORTS: Readonly<Record<TouchDevice, BrowserPaneViewport>> = {
  mobile: { width: 375, height: 812 },
  tablet: { width: 768, height: 1024 }
};

/**
 * Touch points a touch-emulating tab reports (`navigator.maxTouchPoints`).
 * @provenance external
 */
const EMULATED_TOUCH_POINTS = 5;

export type EmulationResolution =
  | { ok: true; status: BrowserPaneEmulationStatus | undefined }
  | { ok: false; error: string };

function sizeProblem(width: number, height: number): string | undefined {
  const inRange = (side: number): boolean =>
    Number.isFinite(side) &&
    side >= BROWSER_PANE_MIN_VIEWPORT_SIDE &&
    side <= BROWSER_PANE_MAX_VIEWPORT_SIDE;
  return inRange(width) && inRange(height)
    ? undefined
    : `The viewport must be ${BROWSER_PANE_MIN_VIEWPORT_SIDE} to ${BROWSER_PANE_MAX_VIEWPORT_SIDE} CSS px on each side.`;
}

/** The status `options` leaves the tab in, given what it showed before; undefined = follows the pane. */
export function resolveEmulation(
  current: BrowserPaneEmulationStatus | undefined,
  options: BrowserPaneEmulation
): EmulationResolution {
  const sized = options.width !== undefined && options.height !== undefined;
  if (sized) {
    const problem = sizeProblem(options.width!, options.height!);
    if (problem) return { ok: false, error: problem };
  }
  const resets = options.preset === "fit";
  const scheme = resets ? options.colorScheme : (options.colorScheme ?? current?.colorScheme);
  let device: Pick<BrowserPaneEmulationStatus, "device" | "width" | "height"> | undefined;
  if (options.preset === "mobile" || options.preset === "tablet") {
    const preset = PRESET_VIEWPORTS[options.preset];
    device = {
      device: options.preset,
      width: sized ? Math.round(options.width!) : preset.width,
      height: sized ? Math.round(options.height!) : preset.height
    };
  } else if (options.preset === "desktop") {
    const preset = DESIGN_DEVICE_PRESETS.desktop;
    device = {
      device: "custom",
      width: sized ? Math.round(options.width!) : preset.width,
      height: sized ? Math.round(options.height!) : preset.height
    };
  } else if (sized) {
    device = {
      device: current?.device ?? "custom",
      width: Math.round(options.width!),
      height: Math.round(options.height!)
    };
  } else if (!resets && current?.device) {
    device = { device: current.device, width: current.width!, height: current.height! };
  }
  if (!device && !scheme) return { ok: true, status: undefined };
  return { ok: true, status: { ...device, ...(scheme ? { colorScheme: scheme } : {}) } };
}

/** "375x812, dark" — how the answer and the pane's indicator name a status. */
export function describeEmulation(status: BrowserPaneEmulationStatus | undefined): string {
  if (!status) return "follows the pane";
  const parts = [
    ...(status.device ? [`${status.width}x${status.height}`] : []),
    ...(status.colorScheme ? [status.colorScheme] : [])
  ];
  return parts.join(", ");
}

interface UserAgentMetadata {
  brands: Array<{ brand: string; version: string }>;
  platform: string;
  platformVersion: string;
  architecture: string;
  model: string;
  mobile: boolean;
}

/** The user agent of a touch device on the running Chromium (`15x.0.6000.0` → major 15x). */
export function emulatedUserAgent(
  device: TouchDevice,
  browserVersion: string
): { userAgent: string; metadata: UserAgentMetadata } {
  const major = browserVersion.split(".")[0] || "120";
  const model = device === "mobile" ? "Pixel 8" : "Pixel Tablet";
  const mobileToken = device === "mobile" ? " Mobile" : "";
  return {
    userAgent: `Mozilla/5.0 (Linux; Android 14; ${model}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0${mobileToken} Safari/537.36`,
    metadata: {
      brands: [{ brand: "Chromium", version: major }],
      platform: "Android",
      platformVersion: "14",
      architecture: "",
      model,
      mobile: device === "mobile"
    }
  };
}

/** Sessions whose touch / user-agent overrides this module switched on (they need switching off). */
const touchEmulated = new WeakSet<CDPSession>();

/**
 * Page zoom is a smaller viewport at a larger scale: at 200 % a 1280 px wide
 * pane lays the page out 640 CSS px wide and paints it at twice the device
 * scale, so media queries react like a browser's zoom, the frame keeps the
 * pane's pixel size and every coordinate (frames, input, screenshots) is in
 * the zoomed CSS px, as for any emulated viewport.
 */
export function zoomedViewport(size: BrowserPaneViewport, zoom: number): BrowserPaneViewport {
  if (zoom === 1) return size;
  return {
    width: Math.max(1, Math.round(size.width / zoom)),
    height: Math.max(1, Math.round(size.height / zoom))
  };
}

/** Sessions whose metrics override this module scaled for a zoom (it needs undoing at 100 %). */
const zoomApplied = new WeakSet<CDPSession>();

export interface DeviceOverrideBase {
  /** The size and scale the page has without emulation: the pane's. */
  viewport: BrowserPaneViewport;
  deviceScaleFactor: number;
  /** The tab's page zoom factor (1 = 100 %). */
  zoom?: number;
  /** The scale the context was created with; another one needs the override too. */
  contextScaleFactor: number;
  browserVersion: string;
}

/**
 * Put the device flags of `status` on `cdp`'s page (size is already Playwright's):
 * a touch device gets the mobile viewport, touch and user agent; anything else
 * gets them taken off again, and the scale override the context cannot give.
 */
export async function applyDeviceOverride(
  cdp: CDPSession,
  status: BrowserPaneEmulationStatus | undefined,
  base: DeviceOverrideBase
): Promise<void> {
  const touch = status?.device === "mobile" || status?.device === "tablet" ? status.device : null;
  const zoom = base.zoom ?? 1;
  const size = zoomedViewport(
    status?.device ? { width: status.width!, height: status.height! } : base.viewport,
    zoom
  );
  const scale = base.deviceScaleFactor * zoom;
  if (touch) {
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      ...size,
      deviceScaleFactor: scale,
      mobile: true
    });
    await cdp.send("Emulation.setTouchEmulationEnabled", {
      enabled: true,
      maxTouchPoints: EMULATED_TOUCH_POINTS
    });
    const agent = emulatedUserAgent(touch, base.browserVersion);
    await cdp.send("Emulation.setUserAgentOverride", {
      userAgent: agent.userAgent,
      userAgentMetadata: agent.metadata
    });
    touchEmulated.add(cdp);
    if (zoom === 1) zoomApplied.delete(cdp);
    else zoomApplied.add(cdp);
    return;
  }
  const leavingTouch = touchEmulated.delete(cdp);
  const leavingZoom = zoom === 1 && zoomApplied.delete(cdp);
  if (zoom !== 1) zoomApplied.add(cdp);
  if (leavingTouch) {
    await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: false });
    await cdp.send("Emulation.setUserAgentOverride", { userAgent: "" });
  }
  if (leavingTouch || leavingZoom || zoom !== 1 || scale !== base.contextScaleFactor) {
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      ...size,
      deviceScaleFactor: scale,
      mobile: false
    });
  }
}

/** True when a Playwright call on the page undoes `status`' device override (see the header). */
export function clobbersDevice(status: BrowserPaneEmulationStatus | undefined): boolean {
  return status?.device === "mobile" || status?.device === "tablet";
}

/**
 * The tab as the user sees it, a PNG of `viewport` CSS px. Playwright's own
 * capture would render the page without the mobile flag and leave its override
 * behind, so this goes through the tab's DevTools session and scales the
 * device-pixel capture back to CSS px.
 */
export async function captureViewportPng(
  cdp: CDPSession,
  viewport: BrowserPaneViewport
): Promise<{ bytes: Buffer; width: number; height: number }> {
  const shot = (await cdp.send("Page.captureScreenshot", { format: "png" })) as { data: string };
  let bytes: Buffer = Buffer.from(shot.data, "base64");
  const dims = pngDimensions(bytes);
  if (dims && (dims.width !== viewport.width || dims.height !== viewport.height)) {
    const { default: sharp } = await import("sharp");
    bytes = await sharp(bytes)
      .resize(viewport.width, viewport.height, { fit: "fill" })
      .png()
      .toBuffer();
  }
  return { bytes, ...viewport };
}

/** `clip` (CSS px) of the emulated render at device pixels, like Playwright's `scale: "device"`. */
export async function captureRegionPng(cdp: CDPSession, clip: BrowserPaneRegion): Promise<Buffer> {
  const shot = (await cdp.send("Page.captureScreenshot", {
    format: "png",
    clip: { ...clip, scale: 1 }
  })) as { data: string };
  return Buffer.from(shot.data, "base64");
}

/** `page`'s color scheme: set, or (undefined) back to the browser's own. */
export async function applyColorScheme(
  page: Page,
  colorScheme: BrowserPaneEmulationStatus["colorScheme"]
): Promise<void> {
  await page.emulateMedia({ colorScheme: colorScheme ?? null });
}

export async function emulateViewport(
  session: BrowserPanePageSession,
  options: BrowserPaneEmulation
): Promise<PaneActionOutcome> {
  const next = resolveEmulation(session.emulation, options);
  if (!next.ok) return { ok: false, error: next.error };
  try {
    await session.setEmulation(next.status);
  } catch (error) {
    noteSuppressedError("browser-pane-emulation.emulateViewport", error, "best-effort");
    return { ok: false, error: "The browser cannot emulate that on this page." };
  }
  const now = describeEmulation(next.status);
  const shown = session.viewport;
  return {
    ok: true,
    label: next.status ? `Showing the page as ${now}` : "Reset the viewport",
    detail: next.status
      ? `Viewport ${now}.`
      : `Viewport ${shown.width}x${shown.height} (follows the pane).`
  };
}
