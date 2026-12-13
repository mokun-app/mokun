/**
 * The guard's route against real Chromium: Chromium follows redirects without
 * asking the route again, so a chain that ends in private space must be refused
 * up front, and a name resolving there never connects.
 */

import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";

import type { Browser } from "playwright";
import { loadPlaywrightModule } from "../browser-verify/playwright.js";
import { BrowserPaneNetworkGuard } from "./browser-pane-network-guard.js";

let browser: Browser | null = null;
let server: Server | null = null;

afterEach(async () => {
  await browser?.close();
  browser = null;
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = null;
});

function respond(req: IncomingMessage, res: ServerResponse): void {
  const redirect = (location: string): void => {
    res.writeHead(302, { location });
    res.end();
  };
  switch (req.url) {
    case "/ok":
      res.writeHead(200, { "content-type": "text/html" });
      res.end("<title>fine</title>");
      return;
    case "/gz":
      res.writeHead(200, { "content-type": "text/html", "content-encoding": "gzip" });
      res.end(gzipSync("<title>zipped</title>"));
      return;
    case "/chain":
      return redirect("/hop");
    case "/hop":
      return redirect("/ok");
    case "/direct":
      return redirect("/hop-private");
    case "/form":
      res.writeHead(200, { "content-type": "text/html" });
      res.end('<form id="f" method="post" action="/post-302"><input name="a" value="b"></form>');
      return;
    case "/post-302":
      return redirect("/post-302-next");
    case "/post-302-next":
      return redirect("http://10.255.255.1/secret");
    case "/post-307":
      res.writeHead(307, { location: "/post-307-next" });
      res.end();
      return;
    case "/post-307-next":
      return redirect("/ok");
    case "/hop-private":
      return redirect("http://10.255.255.1/secret");
    default:
      return redirect("/direct-hop");
  }
}

describe.skipIf(process.env.MOKUN_SKIP_BROWSER_TESTS === "1")(
  "pane network guard (Chromium)",
  () => {
    it("refuses a redirect chain into private space and a name that resolves there", async () => {
      const playwright = await loadPlaywrightModule();
      if (!playwright) return;
      server = createServer(respond);
      await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

      browser = await playwright.chromium.launch({ headless: true });
      const context = await browser.newContext();
      const guard = new BrowserPaneNetworkGuard(async (host) =>
        host === "lan.example.test" ? ["192.168.1.9"] : ["93.184.216.34"]
      );
      await guard.install(context);
      const page = await context.newPage();

      await guard.admitNavigation(`${base}/ok`, "agent");
      await page.goto(`${base}/ok`);
      expect(await page.title()).toBe("fine");
      await page.goto(`${base}/gz`);
      expect(await page.title()).toBe("zipped");
      await page.goto(`${base}/chain`);
      expect(page.url()).toBe(`${base}/ok`);

      await expect(page.goto(`${base}/direct`)).rejects.toThrow(/ERR_BLOCKED_BY_CLIENT/);
      expect(guard.takeRefusal()).toMatch(/not allowed/);

      await expect(page.goto("http://lan.example.test/")).rejects.toThrow(/ERR_BLOCKED_BY_CLIENT/);
      expect(guard.takeRefusal()).toMatch(/not allowed/);
    }, 30_000);

    it("vets the whole chain of a POST that redirects into a GET, and sees only the first hop of a 307", async () => {
      const playwright = await loadPlaywrightModule();
      if (!playwright) return;
      server = createServer(respond);
      await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      browser = await playwright.chromium.launch({ headless: true });
      const context = await browser.newContext();
      const guard = new BrowserPaneNetworkGuard();
      await guard.install(context);
      const asked: string[] = [];
      await context.route("**/*", (route) => {
        asked.push(`${route.request().method()} ${new URL(route.request().url()).pathname}`);
        return route.fallback();
      });
      const page = await context.newPage();
      await guard.admitNavigation(`${base}/form`, "agent");
      await page.goto(`${base}/form`);

      const failed = page.waitForEvent("requestfailed");
      await page.evaluate(`document.getElementById("f").submit()`);
      expect((await failed).failure()?.errorText).toMatch(/ERR_BLOCKED_BY_CLIENT/);
      expect(guard.takeRefusal()).toMatch(/not allowed/);

      // Chromium does not ask the route again for later hops: the 307 chain below is invisible past /post-307.
      const second = await context.newPage();
      await second.goto(`${base}/form`);
      asked.length = 0;
      await second.evaluate(
        `document.getElementById("f").action = "/post-307"; document.getElementById("f").submit()`
      );
      await second.waitForURL(`${base}/ok`);
      expect(asked).toEqual(["POST /post-307"]);
    }, 30_000);

    it("stops a page whose public name really connects to loopback", async () => {
      const playwright = await loadPlaywrightModule();
      if (!playwright) return;
      server = createServer(respond);
      await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
      const port = (server.address() as AddressInfo).port;
      browser = await playwright.chromium.launch({
        headless: true,
        args: ["--host-resolver-rules=MAP rebind.example.test 127.0.0.1"]
      });
      const context = await browser.newContext();
      // The name is public when the guard admits it and loopback on the next lookup, as Chromium's own resolver sees it.
      let lookups = 0;
      const guard = new BrowserPaneNetworkGuard(async () =>
        lookups++ === 0 ? ["93.184.216.34"] : ["127.0.0.1"]
      );
      await guard.install(context);
      const page = await context.newPage();
      const url = `http://rebind.example.test:${port}/ok`;

      expect(await guard.admitNavigation(url, "agent")).toBeUndefined();
      await page.goto(url).catch(() => undefined);
      await page.waitForURL("about:blank");
      expect((await guard.admit(url)).ok).toBe(false);
      expect(guard.takeRefusal()).toMatch(/answered from/);
    }, 30_000);

    it("keeps a public page from reaching loopback and lets a local one", async () => {
      const playwright = await loadPlaywrightModule();
      if (!playwright) return;
      server = createServer((req, res) => {
        res.writeHead(200, { "content-type": req.url === "/probe" ? "text/plain" : "text/html" });
        res.end(req.url === "/probe" ? "secret" : "<title>page</title>");
      });
      await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
      const port = (server.address() as AddressInfo).port;
      browser = await playwright.chromium.launch({ headless: true });
      const context = await browser.newContext();
      const guard = new BrowserPaneNetworkGuard(async () => ["93.184.216.34"]);
      await guard.install(context);
      const page = await context.newPage();
      const probe = `fetch("http://127.0.0.1:${port}/probe", { mode: "no-cors" }).then(() => "reached", () => "blocked")`;

      await guard.admitNavigation(`http://127.0.0.1:${port}/`, "agent");
      await page.goto(`http://127.0.0.1:${port}/`);
      expect(await page.evaluate(probe)).toBe("reached");

      // A page on a public name that reaches the same server: the guard sees a public initiator.
      await page.route("https://public.example.test/", (route) =>
        route.fulfill({ contentType: "text/html", body: "<title>public</title>" })
      );
      await page.goto("https://public.example.test/");
      expect(await page.evaluate(probe)).toBe("blocked");
    }, 30_000);
  }
);
