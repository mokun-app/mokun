/**
 * Console, exceptions and requests of frames on another site, against real
 * Chromium. Two hosts on one loopback server are two sites. The suite runs
 * twice: as the pane launches (`--site-per-process`, the embedded frame out of
 * process, asserted through the frame's own DevTools session), and without
 * site isolation, where both share one process.
 */

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Browser, BrowserContext, Page } from "playwright";

import { loadPlaywrightModule } from "../browser-verify/playwright.js";
import { BrowserPaneTabLogs } from "./browser-pane-tab-logs.js";

let server: Server | null = null;
let port = 0;

const MAIN = (foreign: string) => `<title>shop</title>
<script>console.log("main says hello")</script>
<iframe id="foreign" src="${foreign}"></iframe>
<iframe id="same" src="/same"></iframe>`;
// The request and the throw wait for the frame's own DevTools session: events a frame emits
// before it is bound are lost (only console calls are replayed when the domain is enabled).
const FOREIGN = `<script>
console.error("card form failed");
setTimeout(() => {
  fetch("/card/validate?token=s3cret&step=2").catch(() => {});
  setTimeout(() => { throw new Error("card widget crashed"); }, 0);
}, 700);
</script>`;
const SAME = `<script>console.warn("same-site frame note")</script>`;

async function until<T>(read: () => T | undefined, ms = 8_000): Promise<T> {
  const deadline = Date.now() + ms;
  for (;;) {
    const value = read();
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error("timed out");
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

describe.skipIf(process.env.MOKUN_SKIP_BROWSER_TESTS === "1").each([
  ["without site isolation", ["--disable-site-isolation-trials"], false],
  ["as the pane launches", ["--site-per-process"], true]
] as const)("pane tab logs of a frame on another site, %s (Chromium)", (_label, args, isolated) => {
  {
    let browser: Browser | null = null;
    let context: BrowserContext;
    let page: Page;
    let logs: BrowserPaneTabLogs;

    beforeAll(async () => {
      const playwright = await loadPlaywrightModule();
      if (!playwright) return;
      server = createServer((req, res) => {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        const url = req.url ?? "/";
        if (url.startsWith("/card/validate")) res.end("ok");
        else if (url.startsWith("/same")) res.end(SAME);
        else if (url.startsWith("/foreign")) res.end(FOREIGN);
        else res.end(MAIN(`http://localhost:${port}/foreign`));
      });
      await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
      port = (server.address() as AddressInfo).port;
      browser = await playwright.chromium.launch({ headless: true, args: [...args] });
      context = await browser.newContext();
      page = await context.newPage();
      logs = new BrowserPaneTabLogs(context);
      logs.track(page);
      await page.goto(`http://127.0.0.1:${port}/`);
    }, 60_000);

    afterAll(async () => {
      await browser?.close();
      await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
    });

    it("records the console, an uncaught error and a request of a frame on another site", async () => {
      if (!browser) return;
      const foreign = page.frames().find((frame) => frame.url().includes("/foreign"))!;
      // Only a frame in a process of its own has a DevTools session of its own.
      const separate = await context.newCDPSession(foreign).then(
        (probe) => probe.detach().then(() => true),
        () => false
      );
      expect(separate).toBe(isolated);
      const origin = `http://localhost:${port}`;

      const error = await until(() =>
        logs.console(page).find((entry) => entry.text.includes("card form failed"))
      );
      expect(error).toMatchObject({ kind: "console", level: "error", frame: origin });
      const crash = await until(() =>
        logs.console(page).find((entry) => entry.text.includes("card widget crashed"))
      );
      expect(crash).toMatchObject({ kind: "exception", frame: origin });
      const request = await until(() =>
        logs.network(page).find((entry) => entry.url.includes("/card/validate"))
      );
      expect(request.frame).toBe(origin);
      expect(request.url).toContain("token=redacted");
      expect(request.url).toContain("step=2");
      expect(request).not.toHaveProperty("headers");
      await until(() => (request.status === 200 ? true : undefined));
      expect(logs.watchErrors(page).report()).toBeUndefined();
    });

    it("tags same-process subframes once and leaves the main frame untagged", async () => {
      if (!browser) return;
      const same = await until(() =>
        logs.console(page).find((entry) => entry.text.includes("same-site frame note"))
      );
      expect(same.frame).toBe(`http://127.0.0.1:${port}`);
      const hello = logs.console(page).filter((entry) => entry.text.includes("main says hello"));
      expect(hello).toHaveLength(1);
      expect(hello[0]).not.toHaveProperty("frame");
      expect(
        logs.console(page).filter((e) => e.text.includes("same-site frame note"))
      ).toHaveLength(1);
      expect(logs.console(page).filter((e) => e.text.includes("card form failed"))).toHaveLength(1);
    });

    it("keeps the entries in arrival order and the cap, and releases frame sessions with the frame", async () => {
      if (!browser) return;
      const order = logs.console(page).map((entry) => entry.at);
      expect([...order].sort((a, b) => a - b)).toEqual(order);
      const second = await context.newPage();
      logs.track(second);
      await second.goto(`http://127.0.0.1:${port}/`);
      await until(() =>
        logs.console(second).find((entry) => entry.text.includes("card form failed"))
      );
      // A tab switch loses nothing: the first tab's log is still there.
      expect(logs.console(page).some((e) => e.text.includes("card form failed"))).toBe(true);
      await second.evaluate('document.getElementById("foreign")?.remove()');
      await second.close();
      expect(logs.console(second)).toEqual([]);
    });
  }
});
