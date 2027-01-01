/**
 * Showing a page as a phone, a tablet or a custom size in dark / light mode,
 * against real Chromium: what the page itself sees (media queries, touch,
 * user agent), that the override outlives navigations and pane resizes, that
 * screenshots, frame metadata and click coordinates follow the emulated CSS
 * viewport, and that `fit` hands the pane's size back. The page is invented.
 */

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";

import { loadPlaywrightModule } from "../browser-verify/playwright.js";
import { BrowserPaneHost } from "./browser-pane-host.js";
import { jpegDimensions, pngDimensions } from "./browser-pane-screencast.js";

vi.mock("./browser-pane-ad-block.js", () => ({ enableBrowserPaneAdBlock: async () => undefined }));

const PAGE = `<title>Shop</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  body { margin: 0; background: #fff; }
  @media (prefers-color-scheme: dark) { body { background: #111; } }
</style>
<button id="buy" style="position:fixed;left:280px;top:700px;width:80px;height:40px"
  onclick="document.title = 'bought'">Buy</button>
<script>
window.probe = () => ({
  width: innerWidth,
  height: innerHeight,
  touchPoints: navigator.maxTouchPoints,
  coarse: matchMedia("(pointer: coarse)").matches,
  hoverNone: matchMedia("(hover: none)").matches,
  narrow: matchMedia("(max-width: 600px)").matches,
  dark: matchMedia("(prefers-color-scheme: dark)").matches,
  uaMobile: navigator.userAgentData ? navigator.userAgentData.mobile : null,
  userAgent: navigator.userAgent
});
</script>`;

interface Probe {
  width: number;
  height: number;
  touchPoints: number;
  coarse: boolean;
  hoverNone: boolean;
  narrow: boolean;
  dark: boolean;
  uaMobile: boolean | null;
  userAgent: string;
}

let host: BrowserPaneHost | null = null;
let server: Server | null = null;

afterEach(async () => {
  await host?.dispose();
  host = null;
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = null;
});

async function openShop(): Promise<{ base: string; host: BrowserPaneHost }> {
  server = createServer((_req, res) => {
    res.writeHead(200, { "content-type": "text/html" });
    res.end(PAGE);
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  host = new BrowserPaneHost({ resolveHost: async () => ["93.184.216.34"] });
  await host.resize({ width: 900, height: 700, deviceScaleFactor: 1 });
  expect((await host.navigate(`${base}/`, "agent")).ok).toBe(true);
  return { base, host };
}

async function probe(shop: BrowserPaneHost): Promise<Probe> {
  const result = await shop.agent.evaluate("probe()");
  if (!result.ok) throw new Error(result.error);
  return result.value as Probe;
}

/** The newest frame once its CSS size is `width`x`height` (frames follow a viewport change a beat later). */
async function frameAt(shop: BrowserPaneHost, width: number, height: number) {
  let seq = 0;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const frame = await shop.nextFrame(seq, { waitMs: 1_000 });
    if (!frame) continue;
    seq = frame.seq;
    if (frame.width === width && frame.height === height) return frame;
  }
  throw new Error(`no ${width}x${height} frame arrived`);
}

describe.skipIf(process.env.MOKUN_SKIP_BROWSER_TESTS === "1")(
  "viewport emulation (Chromium)",
  () => {
    it("shows the page as a phone: width, coarse pointer, touch, mobile user agent", async () => {
      if (!(await loadPlaywrightModule())) return;
      const { host: shop } = await openShop();
      const before = await probe(shop);
      expect(before).toMatchObject({ width: 900, touchPoints: 0, coarse: false, narrow: false });

      const emulated = await shop.interactions.emulate({ preset: "mobile" });
      expect(emulated).toMatchObject({ ok: true, detail: "Viewport 375x812." });
      const phone = await probe(shop);
      expect(phone).toMatchObject({
        width: 375,
        height: 812,
        touchPoints: 5,
        coarse: true,
        hoverNone: true,
        narrow: true,
        uaMobile: true
      });
      expect(phone.userAgent).toContain("Mobile");
      expect(phone.userAgent).not.toContain("Headless");

      expect(shop.state()).toMatchObject({
        viewport: { width: 375, height: 812 },
        emulation: { device: "mobile", width: 375, height: 812 }
      });
    }, 40_000);

    it("keeps the dark scheme and the size through a navigation and a pane resize", async () => {
      if (!(await loadPlaywrightModule())) return;
      const { base, host: shop } = await openShop();
      await shop.interactions.emulate({ preset: "mobile", colorScheme: "dark" });
      expect((await probe(shop)).dark).toBe(true);

      expect((await shop.navigate(`${base}/second`, "agent")).ok).toBe(true);
      expect(await probe(shop)).toMatchObject({ width: 375, dark: true, coarse: true });

      await shop.resize({ width: 1100, height: 650, deviceScaleFactor: 1 });
      expect(await probe(shop)).toMatchObject({
        width: 375,
        height: 812,
        dark: true,
        coarse: true
      });
      expect(shop.state()?.viewport).toEqual({ width: 375, height: 812 });

      await shop.interactions.emulate({ colorScheme: "light" });
      expect(await probe(shop)).toMatchObject({ width: 375, dark: false });
    }, 40_000);

    it("takes screenshots from the emulated render and maps clicks into its CSS px", async () => {
      if (!(await loadPlaywrightModule())) return;
      const { host: shop } = await openShop();
      // y=720 lies outside the 900x700 pane, so only the emulated viewport admits it.
      expect((await shop.agent.click({ x: 320, y: 720 })).error).toMatch(
        /outside the 900x700 viewport/
      );
      await shop.interactions.emulate({ preset: "mobile" });

      const shot = await shop.agent.screenshot();
      expect(shot).toMatchObject({ mime: "image/png", width: 375, height: 812 });
      expect(pngDimensions(Buffer.from(shot.base64, "base64"))).toEqual({
        width: 375,
        height: 812
      });

      const clicked = await shop.agent.click({ x: 320, y: 720 });
      expect(clicked.ok).toBe(true);
      expect(clicked.title).toBe("bought");
    }, 40_000);

    it("streams frames whose CSS size is the emulated viewport, and scales them to the pane's again", async () => {
      if (!(await loadPlaywrightModule())) return;
      const { host: shop } = await openShop();
      await shop.nextFrame(0, { waitMs: 3_000 });
      await shop.interactions.emulate({ preset: "mobile" });
      const frame = await frameAt(shop, 375, 812);
      const pixels = (frame.mime === "image/png"
        ? pngDimensions(frame.image)
        : jpegDimensions(frame.image)) ?? {
        width: 0,
        height: 0
      };
      expect(pixels.width).toBeGreaterThanOrEqual(frame.width);
      expect(Math.abs(pixels.height / pixels.width - 812 / 375)).toBeLessThan(0.01);

      await shop.interactions.emulate({ preset: "fit" });
      await frameAt(shop, 900, 700);
    }, 40_000);

    it("resets to the pane with fit and takes a custom size on the desktop engine", async () => {
      if (!(await loadPlaywrightModule())) return;
      const { host: shop } = await openShop();
      await shop.interactions.emulate({ preset: "tablet", colorScheme: "dark" });
      expect(await probe(shop)).toMatchObject({ width: 768, height: 1024, coarse: true });

      const reset = await shop.interactions.emulate({ preset: "fit" });
      expect(reset.detail).toBe("Viewport 900x700 (follows the pane).");
      const back = await probe(shop);
      expect(back).toMatchObject({ width: 900, height: 700, touchPoints: 0, coarse: false });
      expect(back.dark).toBe(false);
      expect(back.userAgent).not.toContain("Pixel");
      expect(shop.state()?.emulation).toBeUndefined();
      expect(shop.state()?.viewport).toEqual({ width: 900, height: 700 });

      // Wider than the pane: the page really lays out at desktop width, and clicks still land.
      const desktop = await shop.interactions.emulate({ preset: "desktop" });
      expect(desktop.detail).toBe("Viewport 1280x800.");
      expect(await probe(shop)).toMatchObject({ width: 1280, height: 800, coarse: false });
      await frameAt(shop, 1280, 800);

      expect((await shop.interactions.emulate({ width: 500, height: 420 })).ok).toBe(true);
      expect(await probe(shop)).toMatchObject({ width: 500, height: 420, coarse: false });
      const refused = await shop.interactions.emulate({ width: 120, height: 420 });
      expect(refused.ok).toBe(false);
      expect(refused.error).toMatch(/200 to 4000 CSS px/);
      expect(await probe(shop)).toMatchObject({ width: 500 });

      // The user's reset button: same result, no agent caption.
      await shop.interactions.showAs("fit");
      expect(shop.state()?.emulation).toBeUndefined();
      expect(await probe(shop)).toMatchObject({ width: 900 });
    }, 40_000);

    it("keeps following the pane after a reset, through a reload and a resize", async () => {
      if (!(await loadPlaywrightModule())) return;
      const { base, host: shop } = await openShop();
      await shop.interactions.emulate({ preset: "mobile" });
      await shop.interactions.emulate({ preset: "desktop" });
      await shop.interactions.showAs("fit");
      await shop.navigate(`${base}/`, "user");
      expect(await probe(shop)).toMatchObject({ width: 900, height: 700, touchPoints: 0 });
      await frameAt(shop, 900, 700);

      await shop.resize({ width: 640, height: 500, deviceScaleFactor: 1 });
      await shop.navigate(`${base}/`, "user");
      expect(await probe(shop)).toMatchObject({ width: 640, height: 500 });
    }, 40_000);

    it("keeps a zoomed capture from undoing the mobile render, and gives each tab its own emulation", async () => {
      if (!(await loadPlaywrightModule())) return;
      const { base, host: shop } = await openShop();
      await shop.interactions.emulate({ preset: "mobile" });
      // A zoomed capture is taken from the mobile render itself (device pixels of its scale).
      const zoomed = await shop.agent.screenshot({
        region: { x: 0, y: 0, width: 300, height: 100 }
      });
      expect(zoomed.region).toMatchObject({ width: 300, height: 100 });
      expect(zoomed.width / zoomed.height).toBe(3);
      expect(await probe(shop)).toMatchObject({ width: 375, touchPoints: 5, coarse: true });

      expect((await shop.newTab(`${base}/other`, "agent")).ok).toBe(true);
      expect(shop.state()?.emulation).toBeUndefined();
      expect(await probe(shop)).toMatchObject({ width: 900, coarse: false });

      const first = shop.state()?.tabs.find((tab) => !tab.active);
      expect((await shop.selectTab(first!.id, "agent")).ok).toBe(true);
      expect(shop.state()?.emulation).toMatchObject({ device: "mobile" });
      expect(await probe(shop)).toMatchObject({ width: 375, touchPoints: 5, coarse: true });
    }, 60_000);
  }
);
