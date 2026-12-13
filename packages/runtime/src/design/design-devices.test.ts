import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  DESIGN_DEVICES,
  DESIGN_DEVICE_PRESETS,
  DESIGN_ZOOM_RANGE,
  designDeviceViewport,
  isDesignDevice
} from "./design-devices.js";

describe("design device views", () => {
  it("pins phone / tablet / desktop sizes; fit is the viewer's own", () => {
    const fit = { width: 900, height: 700 };
    expect(designDeviceViewport("fit", fit)).toBe(fit);
    expect(designDeviceViewport("phone", fit)).toEqual({ width: 390, height: 844 });
    expect(designDeviceViewport("desktop", fit)).toEqual({ width: 1280, height: 800 });
    expect(isDesignDevice("tablet")).toBe(true);
    expect(isDesignDevice("watch")).toBe(false);
  });
});

describe("contracts/design-preview-devices.json", () => {
  const contract = JSON.parse(
    readFileSync(
      new URL("../../../../contracts/design-preview-devices.json", import.meta.url),
      "utf8"
    )
  ) as {
    devices: Array<{ id: string; width: number | null; height: number | null; mobile: boolean }>;
    zoom: { min: number; max: number; steps: number[] };
    mobileUserAgent: string;
  };

  it("names the runtime's devices, sizes and zoom range (the native preview's presentation)", () => {
    expect(contract.devices.map((device) => device.id)).toEqual([...DESIGN_DEVICES]);
    for (const device of contract.devices) {
      if (device.id === "fit") {
        expect(device).toEqual({ id: "fit", width: null, height: null, mobile: false });
        continue;
      }
      const { id, ...size } = device;
      expect(size).toEqual(DESIGN_DEVICE_PRESETS[id as "phone"]);
    }
    expect({ min: contract.zoom.min, max: contract.zoom.max }).toEqual(DESIGN_ZOOM_RANGE);
  });

  it("steps the zoom inside its range, ascending, through 100 %", () => {
    const { min, max, steps } = contract.zoom;
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
    expect(steps.every((step) => step >= min && step <= max)).toBe(true);
    expect(steps).toContain(1);
    expect(contract.mobileUserAgent).toMatch(/Mobile/);
  });
});
