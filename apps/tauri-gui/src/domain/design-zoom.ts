/**
 * The Design canvas: device views and zoom of the native preview frame —
 * client presentation (`contracts/design-preview-devices.json`, pinned by
 * `design-zoom.test.ts`; Mac `DesignCanvasZoom`). A device lays the page out
 * at its CSS size; the zoom draws it larger or smaller (CSS `transform`), or
 * "fit" draws it as large as the slot allows. The "Fit ▾" menu offers
 * `ZOOM_STEPS`; Cmd/Ctrl + and − in the page step through them, Cmd/Ctrl 0
 * and 9 fit (the page agent reports the keys, `zoomForAgentKey`). A deck
 * page scales its fixed stage to its window itself, so the bar's scale
 * multiplies that in (`shownScale`). An
 * iframe cannot change its user agent: a phone or tablet view gets the
 * device's size, not the mobile user agent (documented in CONTRACTS.md).
 */

import { uiText } from "../i18n/ui-text.js";

/** A device view: the slot's own size (`fit`) or a preset. */
export type DesignDevice = "fit" | "phone" | "tablet" | "desktop";

/** `fit` or a fixed scale (0.25–3). */
export type DesignZoom = "fit" | number;

/** CSS-px layout sizes of the presets (`contracts/design-preview-devices.json`). */
export const DESIGN_DEVICE_SIZES: Readonly<
  Record<Exclude<DesignDevice, "fit">, { width: number; height: number; mobile: boolean }>
> = {
  phone: { width: 390, height: 844, mobile: true },
  tablet: { width: 820, height: 1180, mobile: true },
  desktop: { width: 1280, height: 800, mobile: false }
};

/** The preset a board tile was drawn for (`phone` / `tablet` / `desktop`); anything else is none. */
export function devicePreset(value: string | undefined): Exclude<DesignDevice, "fit"> | undefined {
  return value === "phone" || value === "tablet" || value === "desktop" ? value : undefined;
}

/** A deck page's design canvas (`contracts/design-preview-devices.json`); the page scales it to its window. */
export const DESIGN_DECK_STAGE = { width: 1920, height: 1080 } as const;

/** The menu's fixed choices. */
export const ZOOM_STEPS: readonly number[] = [0.5, 0.75, 1, 1.5, 2];

export const DESIGN_ZOOM_RANGE = { min: 0.25, max: 3 } as const;
const RANGE = DESIGN_ZOOM_RANGE;
const TOLERANCE = 0.001;
/** The smallest layout box a zoomed slot gets (a tiny slot at 3× stays a page). */
const MIN_LAYOUT = 120;

/** How the frame is laid out and drawn in a slot of `slot` CSS px. */
export interface DesignFrameLayout {
  /** The page's CSS viewport (the iframe's size before scaling). */
  width: number;
  height: number;
  /** Drawn px per page CSS px. */
  scale: number;
}

/**
 * Fit without a device: the slot itself. A zoom without a device: the slot
 * divided by the zoom, drawn at the zoom (a narrower layout, everything
 * larger — a browser's page zoom). A device: its size, drawn at the zoom, or
 * under `fit` as large as fits the slot.
 */
export function designFrameLayout(
  device: DesignDevice,
  zoom: DesignZoom,
  slot: { width: number; height: number }
): DesignFrameLayout {
  const slotWidth = Math.max(1, slot.width);
  const slotHeight = Math.max(1, slot.height);
  if (device === "fit") {
    if (zoom === "fit") return { width: slotWidth, height: slotHeight, scale: 1 };
    return {
      width: Math.max(MIN_LAYOUT, Math.round(slotWidth / zoom)),
      height: Math.max(MIN_LAYOUT, Math.round(slotHeight / zoom)),
      scale: zoom
    };
  }
  const size = DESIGN_DEVICE_SIZES[device];
  const scale = zoom === "fit" ? Math.min(slotWidth / size.width, slotHeight / size.height) : zoom;
  return { width: size.width, height: size.height, scale };
}

/** The drawn scale the bar shows ("Fit · 64%"), to three decimals. */
export function effectiveScale(layout: DesignFrameLayout): number {
  return Math.round(layout.scale * 1000) / 1000;
}

/**
 * The scale the bar shows: the page zoom, times — for a deck page — the
 * stage's fit to the viewport, so it follows the slot like the slides do.
 */
export function shownScale(layout: DesignFrameLayout, deck: boolean): number {
  if (!deck) return effectiveScale(layout);
  const stageFit = Math.min(
    layout.width / DESIGN_DECK_STAGE.width,
    layout.height / DESIGN_DECK_STAGE.height
  );
  return Math.round(layout.scale * stageFit * 1000) / 1000;
}

/** The bar's zoom state: the page zoom and the scale it shows (none until the page has drawn). */
export function zoomView(
  zoom: DesignZoom,
  layout: DesignFrameLayout | undefined,
  deck: boolean
): { zoom: DesignZoom; effectiveScale: number | undefined } {
  return { zoom, effectiveScale: layout ? shownScale(layout, deck) : undefined };
}

export function zoomLabel(zoom: DesignZoom): string {
  return zoom === "fit" ? uiText("app.domain.zoom.fit") : `${Math.round(zoom * 100)}%`;
}

/** The next step up or down; fit starts from the scale the page is drawn at, else 100%. */
export function steppedZoom(zoom: DesignZoom, up: boolean, effective?: number): number {
  const current = zoom === "fit" ? (effective ?? 1) : zoom;
  const next = up
    ? ZOOM_STEPS.find((step) => step > current + TOLERANCE)
    : [...ZOOM_STEPS].reverse().find((step) => step < current - TOLERANCE);
  return next ?? (up ? ZOOM_STEPS[ZOOM_STEPS.length - 1]! : ZOOM_STEPS[0]!);
}

/** A `zoom` within the range. */
export function clampZoom(zoom: DesignZoom): DesignZoom {
  return zoom === "fit" ? "fit" : Math.min(RANGE.max, Math.max(RANGE.min, zoom));
}

/**
 * A zoom key the page agent reported (the focus is inside the frame):
 * in / out step, reset (Cmd/Ctrl 0) and fit (Cmd/Ctrl 9) both fit (the contract).
 */
export function zoomForAgentKey(
  key: "in" | "out" | "reset" | "fit",
  zoom: DesignZoom,
  effective?: number
): DesignZoom {
  if (key === "in" || key === "out") return steppedZoom(zoom, key === "in", effective);
  return "fit";
}

/** Page media drawn on a fixed canvas (`fixedCanvasMedia` in `contracts/design-preview-devices.json`). */
export const FIXED_CANVAS_MEDIA: readonly string[] = ["deck", "document", "resume", "animation"];

/**
 * Whether choosing a phone, tablet or desktop changes what is seen (Mac `DesignDeviceChoice`).
 * A chosen device keeps its control whatever the page is, so it can be taken back.
 */
export function deviceChoiceApplies(
  medium: string | undefined,
  unitKind: string | undefined,
  device: DesignDevice
): boolean {
  if (device !== "fit") return true;
  return unitKind !== "deck" && !FIXED_CANVAS_MEDIA.includes(medium ?? "");
}
