import { describe, expect, it, vi } from "vitest";
import {
  applyDeviceOverride,
  zoomedViewport,
  describeEmulation,
  emulatedUserAgent,
  emulateViewport,
  resolveEmulation
} from "./browser-pane-emulation.js";
import type { BrowserPanePageSession } from "./browser-pane-page-session.js";
import type { BrowserPaneEmulationStatus } from "./browser-pane-types.js";

const mobile: BrowserPaneEmulationStatus = {
  device: "mobile",
  width: 375,
  height: 812,
  colorScheme: "dark"
};

function resolved(
  current: BrowserPaneEmulationStatus | undefined,
  options: Parameters<typeof resolveEmulation>[1]
): BrowserPaneEmulationStatus | undefined {
  const outcome = resolveEmulation(current, options);
  if (!outcome.ok) throw new Error(outcome.error);
  return outcome.status;
}

describe("resolveEmulation", () => {
  it("gives the presets their device sizes and lets width and height resize the device", () => {
    expect(resolved(undefined, { preset: "mobile" })).toEqual({
      device: "mobile",
      width: 375,
      height: 812
    });
    expect(resolved(undefined, { preset: "tablet" })).toEqual({
      device: "tablet",
      width: 768,
      height: 1024
    });
    expect(resolved(undefined, { preset: "mobile", width: 412, height: 915 })).toEqual({
      device: "mobile",
      width: 412,
      height: 915
    });
  });

  it("makes a size alone a custom viewport, but keeps the touch device it resizes", () => {
    expect(resolved(undefined, { width: 500.4, height: 400 })).toEqual({
      device: "custom",
      width: 500,
      height: 400
    });
    expect(resolved(mobile, { width: 414, height: 896 })).toEqual({
      device: "mobile",
      width: 414,
      height: 896,
      colorScheme: "dark"
    });
  });

  it("changes the color scheme alone without touching the size, and keeps it across a device change", () => {
    expect(resolved(mobile, { colorScheme: "light" })).toEqual({
      ...mobile,
      colorScheme: "light"
    });
    expect(resolved({ colorScheme: "dark" }, { preset: "tablet" })).toEqual({
      device: "tablet",
      width: 768,
      height: 1024,
      colorScheme: "dark"
    });
    expect(resolved(undefined, { colorScheme: "dark" })).toEqual({ colorScheme: "dark" });
  });

  it("shows a desktop-sized page without touch, whatever the pane or the device before was", () => {
    expect(resolved(undefined, { preset: "desktop" })).toEqual({
      device: "custom",
      width: 1280,
      height: 800
    });
    expect(resolved(mobile, { preset: "desktop", width: 1440, height: 900 })).toEqual({
      device: "custom",
      width: 1440,
      height: 900,
      colorScheme: "dark"
    });
  });

  it("resets to nothing with fit, which keeps only a scheme given with it", () => {
    expect(resolved(mobile, { preset: "fit" })).toBeUndefined();
    expect(resolved(mobile, { preset: "fit", colorScheme: "light" })).toEqual({
      colorScheme: "light"
    });
  });

  it("refuses a size outside the allowed side range instead of clamping it", () => {
    for (const [width, height] of [
      [100, 800],
      [800, 5000],
      [Number.NaN, 800]
    ] as const) {
      const outcome = resolveEmulation(undefined, { width, height });
      expect(outcome.ok).toBe(false);
      if (!outcome.ok) expect(outcome.error).toMatch(/200 to 4000 CSS px on each side/);
    }
  });
});

describe("describeEmulation", () => {
  it("names the size and the scheme the way the answer states them", () => {
    expect(describeEmulation(mobile)).toBe("375x812, dark");
    expect(describeEmulation({ colorScheme: "light" })).toBe("light");
    expect(describeEmulation(undefined)).toBe("follows the pane");
  });
});

describe("emulatedUserAgent", () => {
  it("is Android Chrome of the running major, with a Mobile token only for the phone", () => {
    const phone = emulatedUserAgent("mobile", "145.0.7632.6");
    expect(phone.userAgent).toContain("Chrome/145.0.0.0 Mobile Safari/537.36");
    expect(phone.metadata).toMatchObject({ platform: "Android", mobile: true });
    const tablet = emulatedUserAgent("tablet", "145.0.7632.6");
    expect(tablet.userAgent).not.toContain("Mobile");
    expect(tablet.metadata.mobile).toBe(false);
  });
});

describe("applyDeviceOverride", () => {
  const base = {
    viewport: { width: 900, height: 700 },
    deviceScaleFactor: 2,
    contextScaleFactor: 2,
    browserVersion: "145.0.7632.6"
  };

  function recorder() {
    const send = vi.fn(async (_method: string, _params?: unknown) => undefined);
    return { cdp: { send } as never, methods: () => send.mock.calls.map((call) => call[0]) };
  }

  it("puts the mobile viewport, touch and user agent on a touch device, then takes them off", async () => {
    const { cdp, methods } = recorder();
    await applyDeviceOverride(cdp, mobile, base);
    expect(methods()).toEqual([
      "Emulation.setDeviceMetricsOverride",
      "Emulation.setTouchEmulationEnabled",
      "Emulation.setUserAgentOverride"
    ]);
    const first = (cdp as unknown as { send: ReturnType<typeof vi.fn> }).send.mock.calls[0];
    expect(first?.[1]).toMatchObject({ width: 375, height: 812, mobile: true });
    await applyDeviceOverride(cdp, undefined, base);
    expect(methods().slice(3)).toEqual([
      "Emulation.setTouchEmulationEnabled",
      "Emulation.setUserAgentOverride",
      "Emulation.setDeviceMetricsOverride"
    ]);
  });

  it("sends nothing for a page that was never emulated and has the context's scale", async () => {
    const { cdp, methods } = recorder();
    await applyDeviceOverride(cdp, undefined, base);
    await applyDeviceOverride(cdp, { colorScheme: "dark" }, base);
    expect(methods()).toEqual([]);
  });
});

describe("page zoom", () => {
  const base = {
    viewport: { width: 1200, height: 800 },
    deviceScaleFactor: 2,
    contextScaleFactor: 2,
    browserVersion: "145.0.7632.6"
  };

  it("lays the page out at the zoomed size and paints it at the zoomed scale", async () => {
    const send = vi.fn(async (_method: string, _params?: unknown) => undefined);
    await applyDeviceOverride({ send } as never, undefined, { ...base, zoom: 2 });
    expect(send).toHaveBeenCalledWith("Emulation.setDeviceMetricsOverride", {
      width: 600,
      height: 400,
      deviceScaleFactor: 4,
      mobile: false
    });
  });

  it("zooms a touch device's own size and takes the zoom off again at 100 %", async () => {
    const send = vi.fn(async (_method: string, _params?: unknown) => undefined);
    const cdp = { send } as never;
    await applyDeviceOverride(cdp, mobile, { ...base, zoom: 1.5 });
    expect(send.mock.calls[0]?.[1]).toMatchObject({
      width: 250,
      height: 541,
      deviceScaleFactor: 3
    });
    send.mockClear();
    await applyDeviceOverride(cdp, undefined, base);
    await applyDeviceOverride(cdp, undefined, { ...base, zoom: 2 });
    await applyDeviceOverride(cdp, undefined, base);
    const metrics = send.mock.calls.filter(
      (call) => call[0] === "Emulation.setDeviceMetricsOverride"
    );
    expect(metrics.map((call) => call[1])).toEqual([
      { width: 1200, height: 800, deviceScaleFactor: 2, mobile: false },
      { width: 600, height: 400, deviceScaleFactor: 4, mobile: false },
      { width: 1200, height: 800, deviceScaleFactor: 2, mobile: false }
    ]);
  });

  it("scales a viewport by the factor and leaves 100 % alone", () => {
    expect(zoomedViewport({ width: 1280, height: 800 }, 1)).toEqual({ width: 1280, height: 800 });
    expect(zoomedViewport({ width: 1280, height: 800 }, 3)).toEqual({ width: 427, height: 267 });
    expect(zoomedViewport({ width: 1280, height: 800 }, 0.5)).toEqual({
      width: 2560,
      height: 1600
    });
  });
});

describe("emulateViewport", () => {
  function sessionAt(current: BrowserPaneEmulationStatus | undefined) {
    const setEmulation = vi.fn(async () => undefined);
    const session = {
      emulation: current,
      viewport: { width: 1000, height: 600 },
      setEmulation
    } as unknown as BrowserPanePageSession;
    return { session, setEmulation };
  }

  it("applies the resolved status and states the viewport in the answer", async () => {
    const { session, setEmulation } = sessionAt(undefined);
    const outcome = await emulateViewport(session, { preset: "mobile", colorScheme: "dark" });
    expect(setEmulation).toHaveBeenCalledWith(mobile);
    expect(outcome).toMatchObject({ ok: true, detail: "Viewport 375x812, dark." });
  });

  it("answers a reset with the pane's own size", async () => {
    const { session, setEmulation } = sessionAt(mobile);
    const outcome = await emulateViewport(session, { preset: "fit" });
    expect(setEmulation).toHaveBeenCalledWith(undefined);
    expect(outcome.detail).toBe("Viewport 1000x600 (follows the pane).");
  });

  it("refuses a bad size before touching the page, and says so when the browser cannot", async () => {
    const { session, setEmulation } = sessionAt(undefined);
    const refused = await emulateViewport(session, { width: 50, height: 50 });
    expect(refused.ok).toBe(false);
    expect(setEmulation).not.toHaveBeenCalled();
    setEmulation.mockRejectedValueOnce(new Error("Target closed"));
    expect(await emulateViewport(session, { preset: "tablet" })).toEqual({
      ok: false,
      error: "The browser cannot emulate that on this page."
    });
  });
});
