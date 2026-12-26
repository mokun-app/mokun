/**
 * Zoomed screenshots against real Chromium at the pane's 2x device scale: the
 * pixel size of a region, of a downscaled region, and the failure for a region
 * outside the viewport. The page is invented.
 */

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";

import { loadPlaywrightModule } from "../browser-verify/playwright.js";
import { BrowserPaneHost } from "./browser-pane-host.js";
import { pngDimensions } from "./browser-pane-screencast.js";

vi.mock("./browser-pane-ad-block.js", () => ({ enableBrowserPaneAdBlock: async () => undefined }));

const PAGE = `<title>Karte</title><body style="margin:0">
<div style="position:absolute;left:40px;top:30px;width:120px;height:60px;background:#c33;color:#fff">Beschriftung</div>`;

let host: BrowserPaneHost | null = null;
let server: Server | null = null;

afterEach(async () => {
  await host?.dispose();
  host = null;
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = null;
});

async function openPage(deviceScaleFactor: number): Promise<void> {
  server = createServer((_req, res) => {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(PAGE);
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  host = new BrowserPaneHost({ resolveHost: async () => ["93.184.216.34"] });
  await host.resize({ width: 800, height: 600, deviceScaleFactor });
  expect((await host.navigate(`${base}/`, "agent")).ok).toBe(true);
}

function sizeOf(base64: string): { width: number; height: number } | null {
  return pngDimensions(Buffer.from(base64, "base64"));
}

describe.skipIf(process.env.MOKUN_SKIP_BROWSER_TESTS === "1")(
  "zoomed screenshot (Chromium)",
  () => {
    it("renders a region at device scale and downscales it", async () => {
      if (!(await loadPlaywrightModule())) return;
      await openPage(2);
      const region = { x: 40, y: 30, width: 120, height: 60 };
      const sharp = await host!.agent.screenshot({ region });
      expect(sizeOf(sharp.base64)).toEqual({ width: 240, height: 120 });
      expect([sharp.width, sharp.height]).toEqual([240, 120]);
      expect(sharp.region).toEqual(region);

      const half = await host!.agent.screenshot({ region, scale: 0.5 });
      expect(sizeOf(half.base64)).toEqual({ width: 120, height: 60 });

      const plain = await host!.agent.screenshot();
      expect([plain.width, plain.height]).toEqual([800, 600]);
      const whole = await host!.agent.screenshot({ scale: 0.5 });
      expect([whole.width, whole.height]).toEqual([800, 600]);
      expect(whole.region).toEqual({ x: 0, y: 0, width: 800, height: 600 });
    }, 30_000);

    it("cuts a region at the viewport edge and fails for one outside it", async () => {
      if (!(await loadPlaywrightModule())) return;
      await openPage(2);
      const edge = await host!.agent.screenshot({
        region: { x: 700, y: 500, width: 300, height: 300 }
      });
      expect(edge.region).toEqual({ x: 700, y: 500, width: 100, height: 100 });
      expect(sizeOf(edge.base64)).toEqual({ width: 200, height: 200 });
      await expect(
        host!.agent.screenshot({ region: { x: 900, y: 10, width: 50, height: 50 } })
      ).rejects.toThrow("The region lies outside the page's viewport (800x600).");
    }, 30_000);
  }
);
