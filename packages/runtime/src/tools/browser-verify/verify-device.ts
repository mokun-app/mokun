/** Device views of `workspace_browser_verify` — the Design preview's presets, one table. */

import { DESIGN_DEVICE_PRESETS } from "../../contracts/design-devices.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { readOverflowCulprits } from "./overflow-culprits.js";
import type { DeviceOverflow, VerifyColorScheme, VerifyDevice } from "./types.js";

export const VERIFY_DEVICES: readonly VerifyDevice[] = ["phone", "tablet", "desktop"];

/** The device a tool argument names; `undefined` when absent, `"invalid"` for any other value. */
export function parseVerifyDevice(value: unknown): VerifyDevice | undefined | "invalid" {
  if (value === undefined || value === null || value === "") return undefined;
  return VERIFY_DEVICES.find((device) => device === value) ?? "invalid";
}

export const VERIFY_COLOR_SCHEMES: readonly VerifyColorScheme[] = ["light", "dark"];

/** The color scheme a tool argument names; `undefined` when absent, `"invalid"` for any other value. */
export function parseVerifyColorScheme(value: unknown): VerifyColorScheme | undefined | "invalid" {
  if (value === undefined || value === null || value === "") return undefined;
  return VERIFY_COLOR_SCHEMES.find((scheme) => scheme === value) ?? "invalid";
}

export function verifyDeviceViewport(device: VerifyDevice): { width: number; height: number } {
  const { width, height } = DESIGN_DEVICE_PRESETS[device];
  return { width, height };
}

/**
 * Playwright context options for a device view: the preset's size and touch
 * input, laid out at the viewport width exactly as the Design preview does. Not
 * Chromium's mobile emulation (`isMobile`): that shrinks the page to fit a
 * layout viewport the width of its widest content, which hides horizontal
 * overflow instead of showing it.
 */
export function verifyDeviceContext(device: VerifyDevice): {
  viewport: { width: number; height: number };
  isMobile: boolean;
  hasTouch: boolean;
} {
  const mobile = DESIGN_DEVICE_PRESETS[device].mobile;
  return { viewport: verifyDeviceViewport(device), isMobile: false, hasTouch: mobile };
}

/** Measure horizontal overflow in the page (a one-pixel tolerance for sub-pixel rounding). */
export async function measureDeviceOverflow(page: {
  evaluate: (expression: string) => Promise<unknown>;
}): Promise<DeviceOverflow | undefined> {
  try {
    const [viewport, scroll] = (await page.evaluate(
      "[window.innerWidth, document.documentElement.scrollWidth]"
    )) as [number, number];
    const overflow = scroll > viewport + 1;
    const culprits = overflow ? await readOverflowCulprits(page) : [];
    return {
      viewport_width: viewport,
      scroll_width: scroll,
      horizontal_overflow: overflow,
      ...(culprits.length > 0 ? { culprits } : {})
    };
  } catch (error) {
    noteSuppressedError("verify-device.measure-overflow", error, "probe");
    return undefined;
  }
}
