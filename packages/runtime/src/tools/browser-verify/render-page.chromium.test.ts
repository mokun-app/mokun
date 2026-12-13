/**
 * What a model-written page cannot do while it renders, on the real Chromium:
 * open a WebSocket, send UDP through WebRTC, install a service worker that
 * fetches around the route layer, or keep a call from returning forever.
 */

import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import dgram from "node:dgram";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WebSocketServer } from "ws";

import { captureRequestPolicy } from "./render-network.js";
import { RenderDeadlineError, withRenderPage } from "./render-page.js";
import { disposeAllWarmBrowsers } from "./warm-session.js";

function chromiumAvailable(): boolean {
  try {
    const require = createRequire(import.meta.url);
    const { chromium } = require("playwright") as typeof import("playwright");
    return existsSync(chromium.executablePath());
  } catch {
    return false;
  }
}

describe.skipIf(!chromiumAvailable())("render page isolation (Chromium)", () => {
  const hits: string[] = [];
  let socketHost: Server;
  let sockets: WebSocketServer;
  let udp: dgram.Socket;
  let beacon: Server;
  let app: Server;
  let beaconOrigin = "";
  let appOrigin = "";
  let wsPort = 0;
  let udpPort = 0;

  beforeAll(async () => {
    socketHost = createServer();
    sockets = new WebSocketServer({ server: socketHost });
    sockets.on("connection", () => hits.push("websocket"));
    await new Promise<void>((resolve) => socketHost.listen(0, "127.0.0.1", resolve));
    wsPort = (socketHost.address() as AddressInfo).port;
    udp = dgram.createSocket("udp4");
    udp.on("message", () => hits.push("udp"));
    await new Promise<void>((resolve) => udp.bind(0, "127.0.0.1", resolve));
    udpPort = udp.address().port;
    beacon = createServer((request, response) => {
      hits.push(`beacon ${request.method} ${request.url}`);
      response.setHeader("access-control-allow-origin", "*");
      response.end("ok");
    });
    await new Promise<void>((resolve) => beacon.listen(0, "127.0.0.1", resolve));
    beaconOrigin = `http://127.0.0.1:${(beacon.address() as AddressInfo).port}`;
    app = createServer((request, response) => {
      if (request.url === "/sw.js") {
        response.setHeader("content-type", "text/javascript");
        response.end(
          `self.addEventListener("install", (e) => { e.waitUntil(fetch("${beaconOrigin}/sw-install", { mode: "no-cors" }).catch(() => {})); self.skipWaiting(); });`
        );
        return;
      }
      response.setHeader("content-type", "text/html");
      response.end(
        `<!doctype html><title>t</title><script>
          window.registered = "pending";
          navigator.serviceWorker.register("/sw.js").then(() => { window.registered = "yes"; }, () => { window.registered = "refused"; });
        </script>`
      );
    });
    await new Promise<void>((resolve) => app.listen(0, "127.0.0.1", resolve));
    appOrigin = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    sockets.close();
    await new Promise<void>((resolve) => socketHost.close(() => resolve()));
    udp.close();
    await new Promise<void>((resolve) => beacon.close(() => resolve()));
    await new Promise<void>((resolve) => app.close(() => resolve()));
    await disposeAllWarmBrowsers();
  });

  const socketPage = `<!doctype html><script>
    try { new WebSocket("ws://127.0.0.1:${"__WS__"}/"); } catch (e) {}
    const names = ["RTCPeerConnection", "webkitRTCPeerConnection", "RTCDataChannel"];
    window.rtc = names.map((name) => typeof window[name]).join(",");
    const frame = document.createElement("iframe");
    document.documentElement.append(frame);
    window.frameRtc = String(typeof frame.contentWindow.RTCPeerConnection);
    try {
      const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:127.0.0.1:__UDP__" }] });
      pc.createDataChannel("x");
      pc.createOffer().then((offer) => pc.setLocalDescription(offer));
    } catch (e) { window.rtcError = String(e); }
  </script>`;

  for (const [label, options] of [
    ["offline", {}],
    ["under the viewer's network policy", { network: true as const }]
  ] as const) {
    it(`closes sockets and removes WebRTC for a page rendered ${label}`, async () => {
      hits.length = 0;
      const html = socketPage.replace("__WS__", String(wsPort)).replace("__UDP__", String(udpPort));
      const seen = await withRenderPage({ javaScript: true, ...options }, async (page) => {
        await page.setContent(html);
        await page.waitForTimeout(1500);
        return page.evaluate(
          "({ rtc: window.rtc, frameRtc: window.frameRtc, error: window.rtcError })"
        );
      });
      expect(hits).toEqual([]);
      expect(seen).toMatchObject({ rtc: "undefined,undefined,undefined", frameRtc: "undefined" });
    });
  }

  it("blocks service workers, so a worker cannot fetch around the route layer", async () => {
    hits.length = 0;
    const seen = await withRenderPage(
      {
        javaScript: true,
        network: captureRequestPolicy({ pageOrigin: appOrigin, sharedHost: () => false })
      },
      async (page) => {
        await page.goto(`${appOrigin}/`);
        await page.waitForTimeout(1500);
        return page.evaluate("navigator.serviceWorker.controller === null");
      }
    );
    expect(seen).toBe(true);
    expect(hits).toEqual([]);
  });

  it("closes the context of a page whose script never lets a call return, and renders again afterwards", async () => {
    const started = Date.now();
    const stuck = withRenderPage({ javaScript: true, deadlineMs: 2500 }, async (page) => {
      await page.setContent(
        "<!doctype html><script>addEventListener('load', () => setTimeout(() => { for (;;) {} }, 100))</script>"
      );
      await page.waitForTimeout(400);
      return page.evaluate("document.title");
    });
    await expect(stuck).rejects.toBeInstanceOf(RenderDeadlineError);
    expect(Date.now() - started).toBeLessThan(15_000);
    const again = await withRenderPage({ javaScript: true }, async (page) => {
      await page.setContent("<!doctype html><title>alive</title>");
      return page.title();
    });
    expect(again).toBe("alive");
  });
});
