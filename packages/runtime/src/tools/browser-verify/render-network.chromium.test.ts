/**
 * Render network policy on the real Chromium: a page renders under the
 * viewer's policy — admitted library requests load (a stand-in host here),
 * everything else is blocked and named, a failing library is reported, and
 * web fonts are in place before a still is taken.
 */

import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { inspectRenderedPage } from "./render-inspect.js";
import { viewerRequestPolicy, type ViewerRequestPolicy } from "./render-network.js";
import { withArtifactPage } from "./render-export.js";
import { settleFonts, withRenderPage } from "./render-page.js";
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

function fixtureFont(): Buffer {
  const require = createRequire(import.meta.url);
  const root = require.resolve("katex/package.json").replace(/package\.json$/, "");
  return readFileSync(`${root}dist/fonts/KaTeX_Main-Regular.woff2`);
}

describe.skipIf(!chromiumAvailable())("render network policy (Chromium)", () => {
  let server: Server;
  let origin = "";
  let closedOrigin = "";
  let allowFixture: ViewerRequestPolicy;

  beforeAll(async () => {
    const font = fixtureFont();
    server = createServer((request, response) => {
      const path = request.url ?? "";
      response.setHeader("access-control-allow-origin", "*");
      if (path === "/lib.js") {
        response.setHeader("content-type", "text/javascript");
        response.setHeader("content-encoding", "gzip");
        response.end(gzipSync("window.fixtureLib = { ready: true };"));
      } else if (path === "/face.woff2") {
        setTimeout(() => {
          response.setHeader("content-type", "font/woff2");
          response.end(font);
        }, 500);
      } else {
        response.statusCode = 404;
        response.end("missing");
      }
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const closed = createServer();
    await new Promise<void>((resolve) => closed.listen(0, "127.0.0.1", resolve));
    closedOrigin = `http://127.0.0.1:${(closed.address() as AddressInfo).port}`;
    await new Promise<void>((resolve) => closed.close(() => resolve()));
    allowFixture = (url, type) =>
      [origin, closedOrigin].includes(url.origin) &&
      ["script", "stylesheet", "font"].includes(type);
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await disposeAllWarmBrowsers();
  });

  const page = (body: string, head = ""): string =>
    `<!doctype html><html><head><meta charset="utf-8">${head}</head><body>${body}</body></html>`;

  it("loads an admitted library, so its page is not reported as broken", async () => {
    const html = page(
      "<p id=out>x</p><script>document.getElementById('out').textContent = String(fixtureLib.ready)</script>",
      `<script src="${origin}/lib.js"></script>`
    );
    const inspected = await inspectRenderedPage(html, [390], { allowRequest: allowFixture });
    expect(inspected?.errors).toEqual([]);
    expect(inspected?.failedLoads).toEqual([]);
    expect(inspected?.blockedRequests).toEqual([]);
  });

  it("blocks what the viewer policy does not admit and says which request", async () => {
    const html = page(
      `<img src="https://images.example.org/hero.png"><script>fetch("https://api.example.org/data").catch(() => {})</script>` +
        `<script src="${origin}/lib.js"></script><script>window.fixtureLib.ready</script>`
    );
    const inspected = await inspectRenderedPage(html, [390]);
    expect(inspected?.blockedRequests).toEqual(
      expect.arrayContaining([
        "images.example.org (image)",
        "api.example.org (fetch)",
        expect.stringMatching(/^127\.0\.0\.1:\d+ \(script\)$/)
      ])
    );
    expect(inspected?.errors.join(" ")).toMatch(/ready/);
  });

  it("reports a library from an admitted host that fails to load", async () => {
    const html = page(
      "<p>content</p>",
      `<script src="${origin}/missing.js"></script><script src="${closedOrigin}/lib.js"></script>`
    );
    const started = Date.now();
    const inspected = await inspectRenderedPage(html, [390], { allowRequest: allowFixture });
    expect(inspected?.failedLoads).toEqual(
      expect.arrayContaining([`${origin}/missing.js (HTTP 404)`, `${closedOrigin}/lib.js`])
    );
    expect(Date.now() - started).toBeLessThan(20_000);
  });

  it("admits only the viewer's hosts by default and never a loopback address", () => {
    const url = (href: string) => new URL(href);
    expect(
      viewerRequestPolicy(url("https://cdn.jsdelivr.net/npm/gsap@3.12.5/x.js"), "script")
    ).toBe(true);
    expect(viewerRequestPolicy(url("https://fonts.gstatic.com/s/inter.woff2"), "font")).toBe(true);
    expect(viewerRequestPolicy(url("https://cdn.jsdelivr.net/a.png"), "image")).toBe(false);
    expect(viewerRequestPolicy(url("https://cdn.jsdelivr.net/api"), "fetch")).toBe(false);
    expect(viewerRequestPolicy(url("http://cdn.jsdelivr.net/x.js"), "script")).toBe(false);
    expect(viewerRequestPolicy(url("https://evil.example.org/x.js"), "script")).toBe(false);
    expect(viewerRequestPolicy(url("http://127.0.0.1:8080/x.js"), "script")).toBe(false);
  });

  it("waits for web fonts before a page is handed to the capture", async () => {
    const html = page(
      "<script>addEventListener('load', () => document.body.insertAdjacentHTML('beforeend', '<p style=\"font-family: Fixture\">Late</p>'))</script>",
      `<style>@font-face{font-family:Fixture;src:url(${origin}/face.woff2) format("woff2")}</style>`
    );
    const state = await withRenderPage(
      { javaScript: true, network: allowFixture },
      async (renderPage) => {
        await renderPage.setContent(html, { waitUntil: "load" });
        const atLoad = await renderPage.evaluate("document.fonts.check('16px Fixture')");
        await settleFonts(renderPage);
        return {
          atLoad,
          settled: await renderPage.evaluate("document.fonts.check('16px Fixture')")
        };
      }
    );
    expect(state).toEqual({ atLoad: false, settled: true });
  });

  it("renders a page with web fonts from the viewer's hosts only", async () => {
    const html = page(
      "<p>Hello</p>",
      `<style>@font-face{font-family:Fixture;src:url(${origin}/face.woff2) format("woff2")}p{font-family:Fixture}</style>`
    );
    const faceLoaded = await withArtifactPage(html, {}, async (renderPage, load) => {
      await load();
      return renderPage.evaluate("document.fonts.check('16px Fixture')");
    });
    // The stand-in host is not a viewer host: the face is blocked and the wait stays bounded.
    expect(faceLoaded).toBe(false);
  });

  it("reports text below WCAG AA contrast and skips text over images and gradients", async () => {
    const html = page(
      `<p class="faint" style="color:#aaa;background:#fff;font-size:16px">Faint grey on white</p>
       <p class="fine" style="color:#111;background:#fff;font-size:16px">Dark on white</p>
       <p class="big" style="color:#888;background:#fff;font-size:32px">Large grey</p>
       <div style="background:linear-gradient(#fff,#eee)"><p class="over" style="color:#ddd">On a gradient</p></div>
       <div style="background:#222"><p class="light" style="color:#eee">Light on dark</p></div>`
    );
    const inspected = await inspectRenderedPage(html, [390]);
    expect(inspected?.lowContrast).toEqual([
      expect.stringMatching(/^p\.faint 2\.3:1 \(needs 4\.5:1\)$/)
    ]);
  });
});
