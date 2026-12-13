import sharp from "sharp";
import { describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { paneScreenshot } from "./browser-pane-host-state.js";
import type { BrowserPanePageSession } from "./browser-pane-page-session.js";
import { pngDimensions } from "./browser-pane-screencast.js";
import { clipRegionToViewport, zoomedScreenshot } from "./browser-pane-zoom.js";

const viewport = { width: 1280, height: 800 };

async function solidPng(width: number, height: number): Promise<Buffer> {
  return await sharp({
    create: { width, height, channels: 3, background: { r: 20, g: 80, b: 200 } }
  })
    .png()
    .toBuffer();
}

/** A page whose screenshot is a solid PNG at `dpr` device pixels per CSS px of the clip. */
function fakePage(dpr: number, seen: unknown[] = []): Page {
  return {
    screenshot: async (options: {
      clip?: { x: number; y: number; width: number; height: number };
      scale: string;
    }) => {
      seen.push(options);
      const clip = options.clip ?? { x: 0, y: 0, ...viewport };
      return await solidPng(Math.round(clip.width * dpr), Math.round(clip.height * dpr));
    }
  } as unknown as Page;
}

describe("clipRegionToViewport", () => {
  it("cuts a region to the viewport and rejects one without area left", () => {
    expect(clipRegionToViewport({ x: 1200, y: -10, width: 200, height: 100 }, viewport)).toEqual({
      x: 1200,
      y: 0,
      width: 80,
      height: 90
    });
    expect(
      clipRegionToViewport({ x: 1280, y: 0, width: 50, height: 50 }, viewport)
    ).toBeUndefined();
    expect(clipRegionToViewport({ x: -60, y: 0, width: 50, height: 50 }, viewport)).toBeUndefined();
  });
});

describe("zoomedScreenshot", () => {
  it("captures a region at device scale and names the area it covers", async () => {
    const seen: unknown[] = [];
    const shot = await zoomedScreenshot(fakePage(2, seen), viewport, {
      region: { x: 100, y: 50, width: 200, height: 100 }
    });
    expect(seen[0]).toMatchObject({
      scale: "device",
      clip: { x: 100, y: 50, width: 200, height: 100 }
    });
    expect(shot).toMatchObject({ mime: "image/png", width: 400, height: 200 });
    expect(shot.region).toEqual({ x: 100, y: 50, width: 200, height: 100 });
    expect(pngDimensions(Buffer.from(shot.base64, "base64"))).toEqual({ width: 400, height: 200 });
  });

  it("downscales by the share asked and keeps the covered area", async () => {
    const shot = await zoomedScreenshot(fakePage(2), viewport, {
      region: { x: 0, y: 0, width: 200, height: 100 },
      scale: 0.5
    });
    expect([shot.width, shot.height]).toEqual([200, 100]);
    const whole = await zoomedScreenshot(fakePage(2), viewport, { scale: 0.25 });
    expect([whole.width, whole.height]).toEqual([640, 400]);
    expect(whole.region).toEqual({ x: 0, y: 0, ...viewport });
  });

  it("reports the cut region when the request reaches outside", async () => {
    const shot = await zoomedScreenshot(fakePage(1), viewport, {
      region: { x: 1200, y: 700, width: 400, height: 400 }
    });
    expect(shot.region).toEqual({ x: 1200, y: 700, width: 80, height: 100 });
    expect([shot.width, shot.height]).toEqual([80, 100]);
  });

  it("fails clearly for a region outside the viewport", async () => {
    await expect(
      zoomedScreenshot(fakePage(1), viewport, { region: { x: 2000, y: 0, width: 10, height: 10 } })
    ).rejects.toThrow("The region lies outside the page's viewport (1280x800).");
  });

  it("names a failed capture", async () => {
    const page = {
      screenshot: async () => {
        throw new Error("page.screenshot: Timeout 5000ms exceeded.\nCall log:\n - taking");
      }
    } as unknown as Page;
    await expect(zoomedScreenshot(page, viewport, { scale: 0.5 })).rejects.toThrow(
      "The screenshot could not be taken: Timeout 5000ms exceeded."
    );
  });
});

describe("paneScreenshot", () => {
  it("takes the plain capture without a region or scale and the zoomed one with either", async () => {
    const png = await solidPng(5, 3);
    const seen: unknown[] = [];
    const page = {
      screenshot: async (options: unknown) => {
        seen.push(options);
        return png;
      }
    };
    const session = { page } as unknown as BrowserPanePageSession;
    const plain = await paneScreenshot(session, viewport);
    expect(plain).toMatchObject({ mime: "image/png", width: 5, height: 3 });
    expect(plain.region).toBeUndefined();
    const zoomed = await paneScreenshot(session, viewport, { scale: 1 });
    expect(zoomed.region).toEqual({ x: 0, y: 0, ...viewport });
    expect(seen[1]).toMatchObject({ scale: "device" });
  });
});
