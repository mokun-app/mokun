import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Browser } from "playwright";
import { afterEach, describe, expect, it } from "vitest";

import { loadPlaywrightModule } from "./playwright.js";
import { installVerifyNetworkGuard } from "./verify-network-guard.js";

let server: Server | undefined;
let browser: Browser | undefined;

afterEach(async () => {
  await browser?.close();
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  browser = undefined;
  server = undefined;
});

describe.skipIf(process.env.MOKUN_SKIP_BROWSER_TESTS === "1")("verify network guard", () => {
  it("serves a local page, and refuses a redirect and a subrequest into private space", async () => {
    const playwright = await loadPlaywrightModule();
    if (!playwright) return;
    server = createServer((req, res) => {
      if (req.url === "/leak") {
        res.writeHead(302, { location: "http://10.255.255.1/secret" }).end();
        return;
      }
      res.writeHead(200, { "content-type": "text/html" });
      res.end("<title>local</title><body>ok</body>");
    });
    await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    browser = await playwright.chromium.launch({ headless: true });
    const context = await browser.newContext();
    await installVerifyNetworkGuard(context, `${base}/`);
    const page = await context.newPage();

    await page.goto(`${base}/`);
    expect(await page.title()).toBe("local");
    const blocked = await page.evaluate(
      `fetch("http://169.254.169.254/latest/meta-data").then(() => "reached", () => "blocked")`
    );
    expect(blocked).toBe("blocked");
    await expect(page.goto(`${base}/leak`)).rejects.toThrow(/ERR_BLOCKED_BY_CLIENT/);
  }, 30_000);

  it("keeps loopback out of reach when the verified page is public", async () => {
    const playwright = await loadPlaywrightModule();
    if (!playwright) return;
    server = createServer((_req, res) => res.writeHead(200).end("local secret"));
    await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;
    browser = await playwright.chromium.launch({ headless: true });
    const context = await browser.newContext();
    await installVerifyNetworkGuard(context, "https://www.example.test/", async () => [
      "93.184.216.34"
    ]);
    const page = await context.newPage();
    await context.route("https://www.example.test/", (route) =>
      route.fulfill({ contentType: "text/html", body: "<title>public</title>" })
    );
    await page.goto("https://www.example.test/").catch(() => undefined);
    const outcome = await page
      .evaluate(`fetch("http://127.0.0.1:${port}/").then(() => "reached", () => "blocked")`)
      .catch(() => "blocked");
    expect(outcome).toBe("blocked");
  }, 30_000);

  it("loads a verified LAN dev host, keeps other LAN hosts out and refuses metadata", async () => {
    const playwright = await loadPlaywrightModule();
    if (!playwright) return;
    const addresses: Record<string, string> = {
      "devbox.test": "192.168.1.10",
      "other.test": "192.168.1.11",
      "meta.test": "169.254.169.254"
    };
    const resolveHost = async (name: string) => [addresses[name] ?? "93.184.216.34"];
    browser = await playwright.chromium.launch({ headless: true });
    const context = await browser.newContext();
    await installVerifyNetworkGuard(context, "http://devbox.test:3000/", resolveHost);
    await context.route("http://devbox.test:3000/", (route) =>
      route.fulfill({ contentType: "text/html", body: "<title>lan</title>" })
    );
    const page = await context.newPage();
    await page.goto("http://devbox.test:3000/");
    expect(await page.title()).toBe("lan");
    const other = await page.evaluate(
      `fetch("http://other.test:3000/").then(() => "reached", () => "blocked")`
    );
    expect(other).toBe("blocked");
    await expect(
      installVerifyNetworkGuard(await browser.newContext(), "http://meta.test/", resolveHost)
    ).rejects.toThrow(/metadata|link-local/);
  }, 30_000);
});
