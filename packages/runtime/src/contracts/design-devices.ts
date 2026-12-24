/**
 * Device views of a design page — the presets the native Design preview lays
 * a page out at (client presentation, `contracts/design-preview-devices.json`)
 * and the video export films at (`?export=mp4&device=phone`). `fit` is the
 * viewer's own size. One table for the runtime; the contract is pinned to it.
 */

export const DESIGN_DEVICES = ["fit", "phone", "tablet", "desktop"] as const;
export type DesignDevice = (typeof DESIGN_DEVICES)[number];

/** CSS-px viewports of current mainstream devices; `mobile` = touch + mobile layout rules. */
export const DESIGN_DEVICE_PRESETS: Readonly<
  Record<Exclude<DesignDevice, "fit">, { width: number; height: number; mobile: boolean }>
> = {
  phone: { width: 390, height: 844, mobile: true },
  tablet: { width: 820, height: 1180, mobile: true },
  desktop: { width: 1280, height: 800, mobile: false }
};

/** Zoom range of the native preview (the contract's `zoom.min` / `zoom.max`). */
export const DESIGN_ZOOM_RANGE = { min: 0.25, max: 3 } as const;

export function isDesignDevice(value: unknown): value is DesignDevice {
  return typeof value === "string" && (DESIGN_DEVICES as readonly string[]).includes(value);
}

/** The viewport a device asks for; `fit` keeps `fit`. */
export function designDeviceViewport(
  device: DesignDevice,
  fit: { width: number; height: number }
): { width: number; height: number } {
  if (device === "fit") return fit;
  const preset = DESIGN_DEVICE_PRESETS[device];
  return { width: preset.width, height: preset.height };
}
