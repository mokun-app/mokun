import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  DESIGN_DEVICE_SIZES,
  DESIGN_ZOOM_RANGE,
  ZOOM_STEPS,
  DESIGN_DECK_STAGE,
  deviceChoiceApplies,
  FIXED_CANVAS_MEDIA,
  designFrameLayout,
  devicePreset,
  effectiveScale,
  shownScale,
  steppedZoom,
  zoomForAgentKey,
  zoomLabel,
  type DesignDevice,
  type DesignZoom
} from "./design-zoom.js";

const contract = JSON.parse(
  readFileSync(
    new URL("../../../../contracts/design-preview-devices.json", import.meta.url),
    "utf8"
  )
) as {
  devices: Array<{ id: string; width: number | null; height: number | null; mobile: boolean }>;
  zoom: { min: number; max: number; steps: number[] };
  deck: { width: number; height: number };
  fixedCanvasMedia: string[];
};

describe("design canvas zoom", () => {
  it("pins devices and zoom to contracts/design-preview-devices.json", () => {
    expect(contract.devices.map((device) => device.id)).toEqual([
      "fit",
      ...Object.keys(DESIGN_DEVICE_SIZES)
    ]);
    for (const device of contract.devices) {
      if (device.id === "fit") {
        expect(device.width).toBeNull();
        continue;
      }
      expect(DESIGN_DEVICE_SIZES[device.id as keyof typeof DESIGN_DEVICE_SIZES]).toEqual({
        width: device.width,
        height: device.height,
        mobile: device.mobile
      });
    }
    expect(DESIGN_ZOOM_RANGE).toEqual({ min: contract.zoom.min, max: contract.zoom.max });
    expect(ZOOM_STEPS).toEqual(contract.zoom.steps);
    expect(DESIGN_DECK_STAGE).toEqual(contract.deck);
  });

  it("steps through the menu's choices, starting from the drawn scale when fitted", () => {
    expect(steppedZoom(1, true)).toBe(1.5);
    expect(steppedZoom(1, false)).toBe(0.75);
    expect(steppedZoom("fit", true, 0.64)).toBe(0.75);
    expect(steppedZoom("fit", false, 0.64)).toBe(0.5);
    expect(steppedZoom(2, true)).toBe(2);
    expect(steppedZoom(0.5, false)).toBe(0.5);
  });

  it("labels fit and percentages", () => {
    expect(zoomLabel("fit")).toBe("Fit");
    expect(zoomLabel(0.75)).toBe("75%");
  });

  it("lays the frame out like the browser's page zoom and draws devices at the zoom or fitted", () => {
    const slot = { width: 800, height: 600 };
    expect(designFrameLayout("fit", "fit", slot)).toEqual({ width: 800, height: 600, scale: 1 });
    // A zoom without a device: a narrower layout drawn larger.
    expect(designFrameLayout("fit", 2, slot)).toEqual({ width: 400, height: 300, scale: 2 });
    // A device keeps its CSS size; fit draws it as large as the slot allows.
    const phone = designFrameLayout("phone", "fit", slot);
    expect(phone).toMatchObject({ width: 390, height: 844 });
    expect(effectiveScale(phone)).toBe(0.711);
    expect(designFrameLayout("desktop", 0.5, slot)).toEqual({
      width: 1280,
      height: 800,
      scale: 0.5
    });
    // A tiny slot at a large zoom still lays out a page.
    expect(designFrameLayout("fit", 3, { width: 90, height: 60 })).toMatchObject({
      width: 120,
      height: 120
    });
  });

  it("shows a deck page's drawn scale and follows the slot", () => {
    const at = (
      width: number,
      height: number,
      device: DesignDevice = "fit",
      zoom: DesignZoom = "fit"
    ) => designFrameLayout(device, zoom, { width, height });
    expect(shownScale(at(960, 700), false)).toBe(1);
    expect(shownScale(at(960, 700), true)).toBe(0.5);
    // Resizing the canvas updates it: the stage refits.
    expect(shownScale(at(480, 700), true)).toBe(0.25);
    // The slot's height can limit the stage.
    expect(shownScale(at(1920, 540), true)).toBe(0.5);
    // A page zoom narrows the layout and the stage refits: the same drawn size.
    expect(shownScale(at(960, 540, "fit", 2), true)).toBe(0.5);
    // A device lays the page out at its own size.
    expect(shownScale(at(800, 600, "phone"), true)).toBe(
      Math.round(0.711 * (390 / 1920) * 1000) / 1000
    );
  });

  it("reads the page agent's zoom keys: in / out step, reset and fit fit", () => {
    expect(zoomForAgentKey("in", 1)).toBe(1.5);
    expect(zoomForAgentKey("out", "fit", 0.64)).toBe(0.5);
    expect(zoomForAgentKey("reset", 2)).toBe("fit");
    expect(zoomForAgentKey("fit", 2)).toBe("fit");
  });
});

describe("devicePreset", () => {
  it("keeps the presets a board tile can name and drops anything else", () => {
    expect(devicePreset("phone")).toBe("phone");
    expect(devicePreset("desktop")).toBe("desktop");
    expect(devicePreset("fit")).toBeUndefined();
    expect(devicePreset(undefined)).toBeUndefined();
  });
});

describe("where a device choice is offered", () => {
  it("is nowhere on a fixed canvas, unless a device is already chosen", () => {
    expect(FIXED_CANVAS_MEDIA).toEqual(contract.fixedCanvasMedia);
    for (const medium of FIXED_CANVAS_MEDIA) {
      expect(deviceChoiceApplies(medium, "page", "fit")).toBe(false);
    }
    expect(deviceChoiceApplies(undefined, "deck", "fit")).toBe(false);
    expect(deviceChoiceApplies("website", "film", "fit")).toBe(true);
    expect(deviceChoiceApplies("document", "page", "phone")).toBe(true);
  });
});
