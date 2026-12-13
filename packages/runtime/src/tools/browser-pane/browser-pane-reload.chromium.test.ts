/**
 * Agent reload against real Chromium: `Network.setCacheDisabled` on a second
 * CDP session must bypass the cache for a reload Playwright issues on its own
 * session, and must switch back off afterwards (the premise of
 * `stepPageHistory`'s `bypassCache`).
 */

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";

import type { Browser } from "playwright";
import { loadPlaywrightModule } from "../browser-verify/playwright.js";
import { stepPageHistory } from "./browser-pane-actions.js";

let browser: Browser | null = null;
let server: Server | null = null;

afterEach(async () => {
  await browser?.close();
  browser = null;
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = null;
});

describe.skipIf(process.env.MOKUN_SKIP_BROWSER_TESTS === "1")("pane reload (Chromium)", () => {
  it("shows the fresh bundle on an agent reload and keeps the cache for a user reload", async () => {
    const playwright = await loadPlaywrightModule();
    if (!playwright) return;
    let version = 1;
    let scriptHits = 0;
    server = createServer((req, res) => {
      if (req.url === "/app.js") {
        scriptHits += 1;
        res.writeHead(200, {
          "content-type": "text/javascript",
          "cache-control": "max-age=3600"
        });
        res.end(`document.title = "v${version}";`);
        return;
      }
      res.writeHead(200, { "content-type": "text/html" });
      res.end('<script src="/app.js"></script>');
    });
    await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    browser = await playwright.chromium.launch({ headless: true });
    const page = await (await browser.newContext()).newPage();
    await page.goto(origin);
    expect(await page.title()).toBe("v1");

    version = 2;
    await stepPageHistory(page, "reload", 10_000);
    expect(await page.title()).toBe("v1");
    expect(scriptHits).toBe(1);

    await stepPageHistory(page, "reload", 10_000, { bypassCache: true });
    expect(await page.title()).toBe("v2");
    expect(scriptHits).toBe(2);

    // The bypass ended with the call: the next plain reload is cache-served again.
    await stepPageHistory(page, "reload", 10_000);
    expect(scriptHits).toBe(2);
  }, 60_000);

  it("never sends a submitted form again on a held back or reload", async () => {
    const playwright = await loadPlaywrightModule();
    if (!playwright) return;
    let orders = 0;
    server = createServer((req, res) => {
      res.writeHead(200, { "content-type": "text/html", "cache-control": "no-store" });
      if (req.method === "POST") {
        orders += 1;
        res.end(`<title>ordered ${orders}</title>`);
        return;
      }
      res.end('<title>cart</title><form method="post" action="/order"><button>Buy</button></form>');
    });
    await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    browser = await playwright.chromium.launch({ headless: true });
    const page = await (await browser.newContext()).newPage();
    await page.goto(origin);
    await page.getByRole("button").click();
    await page.waitForURL(`${origin}/order`);

    const held = { bypassCache: true, holdResubmits: true };
    expect(await stepPageHistory(page, "reload", 10_000, held)).toBe("resubmit");
    expect(orders).toBe(1);
    expect(await page.title()).toBe("ordered 1");

    await page.goto(`${origin}/elsewhere`);
    expect(await stepPageHistory(page, "back", 10_000, held)).toBe("resubmit");
    expect(orders).toBe(1);
    expect(page.url()).toBe(`${origin}/elsewhere`);

    // Without the hold the browser repeats the order; the guard is what stops it.
    await page.goto(origin);
    await page.getByRole("button").click();
    await page.waitForURL(`${origin}/order`);
    await stepPageHistory(page, "reload", 10_000);
    expect(orders).toBe(3);
    // An ordinary page still moves.
    await page.goto(origin);
    await page.goto(`${origin}/elsewhere`);
    expect(await stepPageHistory(page, "back", 10_000, held)).toBe("moved");
  }, 60_000);
});
